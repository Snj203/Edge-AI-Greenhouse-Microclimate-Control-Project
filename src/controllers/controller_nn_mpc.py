"""
NN-MPC controller: model predictive control with the trained network as the greenhouse model.

Every control step (5 min):
  1. Read the sensors and the weather forecast for the horizon (without a forecast in the message
     the current weather is assumed to stay).
  2. Update the temperature bias (model correction, below).
  3. Find the actuator plan u_0 … u_{N−1} (heater and vents, 0–100 %) that minimises

         J = Σ_k  α·E(u_k) + β·D(T_{k+1}) + γ·|Δu_k|²

     D(T)     objective "track" (the plan's): (T − T_target)²
              objective "band": squared distance outside the comfort band [low, high], zero inside it
              objective "ti" (temperature integration): squared distance outside the hard limits
              (18-27 °C), plus once per plan λ·max(0, 22 − today's mean)², where today's mean = measured
              temperatures since midnight + the prediction up to the end of the horizon (the rest of
              the day counted at 22 °C). Horizon 6 h, each actuator level held 30 min (control blocks)
     T_{k+1}  temperature predicted by chaining the network over the plan
     E(u_k)   heater + fan energy of step k in kWh for the whole greenhouse
     Δu_k     change of the actuator levels (fractions 0–1) from the previous step. The plan's
              formula has no such term; without it the MPC switches the heater up and down every
              step. γ is tuned like the PID gains (scripts/tune_mpc.py).
  4. Apply only u_0 (receding horizon). The next step starts from the plan shifted by one step.
     Like the PID, the vents stay closed while the heater is on.

Optimiser: SciPy SLSQP with bounds 0–100 %; the exact gradient dJ/du comes from the network rebuilt
in CasADi (src/models/casadi_surrogate.py).

Model correction (offset-free MPC). In closed loop the network has a small steady error: it was
trained on days that start from a greenhouse without control, while the runs start from a heated
one, and the warm floor is not among its inputs. Without a correction the MPC holds 22.2 °C instead
of 22.0 in winter. So at every step the controller compares the new reading with its own one-step
prediction from the previous step, moves a temperature bias d by `bias_gain` × that error and adds
d to every predicted step. This works like the I part of a PID.
"""

from datetime import datetime
from pathlib import Path

import casadi as ca
import numpy as np
from scipy.optimize import minimize

from src.controllers.base import Controller
from src.models.architecture import SurrogateModel
from src.models.casadi_surrogate import casadi_step
from src.utils.config import resolve_path

BIAS_LIMIT = 0.5         # °C per step; limits the correction if a reading is ever wildly off
INTERLOCK_LEVEL = 0.005  # heater fraction (0.5 %) above which the vents stay closed
OBJECTIVES = ("track", "band", "ti")


# The NN-MPC controller
class NNMPCController(Controller):
    # Store the settings and build the cost function J with its gradient in CasADi
    def __init__(self, model: SurrogateModel, target: float, horizon: int = 12, alpha: float = 1.0,
                 beta: float = 10.0, kwh_per_step: tuple[float, float] = (4.1667, 0.0833),
                 u_max: tuple[float, float] = (100.0, 100.0), move_weight: float = 0.0, max_iterations: int = 100,
                 bias_gain: float = 0.3, interlock: bool = True, name: str = "nn_mpc",
                 objective: str = "track", band: tuple[float, float] = (21.0, 23.0),
                 block_steps: int = 1, bias_steps: int | None = None,
                 ti_mean: float = 22.0, ti_weight: float = 2000.0, ti_window_steps: int = 288):
        super().__init__()
        if list(model.control_names) != ["heater_power", "ventilation_rate"]:
            raise ValueError("the network must take heater_power and ventilation_rate as actuators")
        if objective not in OBJECTIVES:
            raise ValueError(f"objective must be one of {OBJECTIVES}, got '{objective}'")
        self.objective = objective
        self.band = (float(band[0]), float(band[1]))
        self.model = model
        self.target, self.N = float(target), int(horizon)
        # the plan holds each actuator level for `block_steps` steps (1 = a new level every step)
        self.block = max(1, int(block_steps))
        self.n_blocks = -(-self.N // self.block)
        # the temperature bias is added for the first `bias_steps` steps only, then the reached offset is kept
        self.bias_steps = self.N if bias_steps is None else int(bias_steps)
        # temperature integration: the day's mean (from midnight, ti_window_steps steps per day) ≥ ti_mean
        self.ti_mean, self.ti_weight = float(ti_mean), float(ti_weight)
        self.day_steps = int(ti_window_steps)
        self.alpha, self.beta, self.gamma = float(alpha), float(beta), float(move_weight)
        self.kwh = np.asarray(kwh_per_step, float)  # kWh per step at 100 % (heater, fans)
        self.u_max = np.asarray(u_max, float)
        self.max_iterations = int(max_iterations)
        self.bias_gain, self.interlock = float(bias_gain), bool(interlock)
        self.forecast_steps = self.N
        self.name = name
        self.state_names, self.weather_names = model.state_names, model.weather_names
        self.n_s, self.n_w = model.n_state, len(model.weather_names)
        self._step = casadi_step(model)
        self._fg = self._build_cost()
        self.reset()

    # Build from the config (`mpc` section); keyword arguments override it (e.g. horizon, move_weight,
    # objective, band, target). γ defaults to the value tuned for the chosen objective
    @classmethod
    def from_config(cls, cfg: dict, model_path: str | Path | None = None, **overrides) -> "NNMPCController":
        m = cfg["mpc"]
        emu = cfg["emulator"]
        phys = emu["physics"]
        area_kw, dt_h = emu["floor_area_m2"] / 1000.0, emu["timestep_minutes"] / 60.0
        model = SurrogateModel.load(resolve_path(model_path or cfg["nn"]["model_path"]))
        objective = overrides.get("objective", m.get("objective", "track"))
        gamma = m["move_weight_band"] if objective == "band" and "move_weight_band" in m else m["move_weight"]
        kwargs = dict(
            target=cfg["target"]["temperature"], horizon=m["horizon_steps"], alpha=m["alpha"], beta=m["beta"],
            kwh_per_step=(float(phys["heater_max_power"]) * area_kw * dt_h,
                          float(phys["vent_fan_power"]) * area_kw * dt_h),
            u_max=(m["max_heater_power"], m["max_vent_rate"]), move_weight=gamma,
            max_iterations=m["max_iterations"], bias_gain=m["bias_gain"], interlock=m["interlock"],
            objective=objective, band=tuple(m.get("band", (21.0, 23.0))),
            name="nn_mpc_band" if objective == "band" else "nn_mpc")
        if objective == "ti":  # temperature integration: its own horizon, control blocks and weights
            ti = m["ti"]
            kwargs.update(horizon=ti["horizon_steps"], block_steps=ti["block_steps"], bias_steps=ti["bias_steps"],
                          band=(ti["low"], ti["high"]), beta=ti["limit_weight"], ti_mean=ti["mean_target"],
                          ti_weight=ti["mean_weight"], ti_window_steps=ti["window_steps"],
                          move_weight=ti["move_weight"], name="nn_mpc_ti")
        kwargs.update(overrides)
        return cls(model, **kwargs)

    # Comfort term of one predicted temperature (CasADi expression)
    def _deviation(self, t):
        if self.objective in ("band", "ti"):  # ti: the hard limits, as a steep penalty
            low, high = self.band
            return ca.fmax(low - t, 0) ** 2 + ca.fmax(t - high, 0) ** 2
        return (t - self.target) ** 2

    # J(plan) and dJ/dplan as one CasADi function of: plan x (fractions h0, v0, h1, v1, ... one pair per block),
    # current state s0, forecast w, temperature bias d, last applied command u_prev, first (0 = nothing applied
    # yet) and past_sum (sum of the measured temperatures in the TI window; unused by the other objectives)
    def _build_cost(self) -> ca.Function:
        N, n_s, n_w = self.N, self.n_s, self.n_w
        x = ca.SX.sym("x", 2 * self.n_blocks)
        s0 = ca.SX.sym("s0", n_s)
        w = ca.SX.sym("w", N * n_w)
        d = ca.SX.sym("d")
        u_prev = ca.SX.sym("u_prev", 2)
        first = ca.SX.sym("first")
        past_sum = ca.SX.sym("past_sum")   # TI: sum of today's measured temperatures
        mask = ca.SX.sym("mask", N)        # TI: 1 for predicted steps that are still today
        n_req = ca.SX.sym("n_req")         # TI: number of today's steps counted (measured + predicted)
        s, J, last, t_sum = s0, 0, u_prev, 0
        for k in range(N):
            b = k // self.block
            uk = x[2 * b:2 * b + 2]
            s = self._step(ca.vertcat(s, uk * self.u_max, w[k * n_w:(k + 1) * n_w]))
            if k < self.bias_steps:
                s = ca.vertcat(s[0] + d, s[1:])
            if k % self.block == 0:  # a new actuator level starts here
                J += self.gamma * ca.sumsqr(uk - last) * (first if k == 0 else 1)
                last = uk
            J += self.alpha * ca.dot(uk, self.kwh) + self.beta * self._deviation(s[0])
            t_sum += mask[k] * s[0]
        if self.objective == "ti":
            # today's mean so far + predicted rest within the horizon; the steps of today after the horizon are
            # assumed to be at the target, so the shortfall must be made up within the horizon
            mean = (past_sum + t_sum) / n_req
            J += self.ti_weight * ca.fmax(self.ti_mean - mean, 0) ** 2
        return ca.Function("mpc_cost", [x, s0, w, d, u_prev, first, past_sum, mask, n_req], [J, ca.gradient(J, x)])

    # J and its gradient for a plan x, state s0, forecast w (flat), bias d, last command u_prev (None = none yet);
    # TI only: sum of today's measured temperatures, mask of the predicted steps still today, their total count
    def cost(self, x: np.ndarray, s0: np.ndarray, w: np.ndarray, d: float = 0.0,
             u_prev: np.ndarray | None = None, past_sum: float = 0.0, mask: np.ndarray | None = None,
             n_req: float = 1.0) -> tuple[float, np.ndarray]:
        first = 0.0 if u_prev is None else 1.0
        u_prev = np.zeros(2) if u_prev is None else np.asarray(u_prev, float)
        mask = np.zeros(self.N) if mask is None else mask
        J, g = self._fg(x, s0, w, d, u_prev, first, past_sum, mask, n_req)
        return float(J), np.asarray(g).ravel()

    # Start a new run: empty plan, no bias, nothing applied yet, no temperatures of today yet
    def reset(self):
        self.plan = np.zeros(2 * self.n_blocks)
        self.bias = 0.0
        self._last_input: np.ndarray | None = None  # [state, actuators, weather] of the previous step
        self._last_u: np.ndarray | None = None      # last applied command, fractions 0–1
        self._today: list[float] = []                # TI: measured temperatures since midnight

    # Weather for the N steps of the horizon (N × n_weather); the current weather if there is no forecast
    def forecast(self, obs: dict) -> np.ndarray:
        rows = [[f[n] for n in self.weather_names] for f in obs.get("forecast", [])[:self.N]]
        if not rows:
            rows = [[obs[n] for n in self.weather_names]]
        rows += [rows[-1]] * (self.N - len(rows))
        return np.asarray(rows, float)

    # TI bookkeeping for this step: sum of today's measured temperatures (steps before the run started count
    # as the target), mask of the predicted steps that are still today, and the number of today's steps counted
    def _ti_window(self, obs: dict, t_now: float) -> tuple[float, np.ndarray, float]:
        mask = np.zeros(self.N)
        if self.objective != "ti":
            return 0.0, mask, 1.0
        if "timestamp" in obs:
            ts = datetime.fromisoformat(str(obs["timestamp"]))
            i = (ts.hour * 60 + ts.minute) * self.day_steps // 1440  # step of the day
        else:
            i = len(self._today)
        if i < len(self._today) or i == 0:
            self._today = []  # a new day
        self._today.append(t_now)
        n_past = i + 1
        past_sum = sum(self._today) + (n_past - len(self._today)) * self.ti_mean
        h_today = max(0, min(self.N, self.day_steps - n_past))
        mask[:h_today] = 1.0
        return float(past_sum), mask, float(n_past + h_today)

    # One network step (without the bias) for an input vector [state, actuators %, weather]
    def predict_next(self, x_input: np.ndarray) -> np.ndarray:
        return np.asarray(self._step(x_input)).ravel()

    # One control step: update the bias, optimise the plan, apply its first step
    def compute(self, obs: dict) -> tuple[float, float]:
        s0 = np.array([obs[n] for n in self.state_names], float)
        w = self.forecast(obs)
        if self._last_input is not None:
            predicted = self.predict_next(self._last_input)[0] + self.bias
            self.bias = float(np.clip(self.bias + self.bias_gain * (s0[0] - predicted), -BIAS_LIMIT, BIAS_LIMIT))

        past_sum, mask, n_req = self._ti_window(obs, float(s0[0]))
        res = minimize(self.cost, self.plan, args=(s0, w.ravel(), self.bias, self._last_u, past_sum, mask, n_req),
                       jac=True,
                       method="SLSQP", bounds=[(0.0, 1.0)] * (2 * self.n_blocks),
                       options={"maxiter": self.max_iterations})
        plan = np.clip(res.x, 0.0, 1.0).reshape(self.n_blocks, 2)
        if self.interlock:  # no ventilation while the heater is on
            plan[plan[:, 0] > INTERLOCK_LEVEL, 1] = 0.0
        # starting point for the next step: shifted by one step (blocks of one step) or kept (longer blocks)
        self.plan = (np.vstack([plan[1:], plan[-1:]]) if self.block == 1 else plan).ravel()
        self._last_u = plan[0].copy()
        heater, vent = plan[0] * self.u_max
        self._last_input = np.concatenate([s0, [heater, vent], w[0]])
        self.last_info = {"mpc_iterations": int(res.nit), "mpc_converged": bool(res.success),
                          "mpc_cost": float(res.fun), "mpc_bias": self.bias}
        return float(heater), float(vent)
