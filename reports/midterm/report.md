# Edge-AI Greenhouse Microclimate Control Using NN-MPC

**Midterm report**

Minbaev Sanzhar, COMSE-23<br>
Source code: <https://github.com/Snj203/Edge-AI-Greenhouse-Microclimate-Control-Project>

---

## 1. Introduction

### 1.1 Problem description

A greenhouse has to be heated at night and ventilated during the day. Heating is its largest running cost,
and the indoor climate decides how well the crop grows. The real greenhouse used in this project (Texcoco,
Mexico, one week of September 2025, no climate control) shows the problem clearly: the indoor temperature is
below 20 °C 55 % of the time and above 24 °C 32 % of the time.

The usual controller is a PID. It reacts to the error that already exists: it starts ventilating only after
the greenhouse has become too warm, and it cannot see that the morning sun is about to heat it up. Model
predictive control (MPC) instead uses a model of the greenhouse to plan the heater and ventilation for the
next hour and applies only the first step of the plan. In this project the model inside the MPC is a neural
network trained on data (NN-MPC). The question is whether this foresight saves energy or improves the climate.

**Research question:** how does NN-MPC compare to PID control in energy efficiency and climate stability?

### 1.2 Objectives

1. Build a physics-based greenhouse emulator and calibrate it to the real data.
2. Train a neural network that predicts the greenhouse state 5 minutes ahead (temperature error < 0.5 °C).
3. Implement and tune a PID controller as the baseline.
4. Implement an NN-MPC controller that plans 1 hour ahead and computes a step in < 500 ms (edge device budget).
5. Compare both controllers in energy use and temperature stability (plan targets: ≥ 15 % energy saving,
   temperature RMSE ≤ 1 °C).
6. Connect emulator and controller through MQTT, as real sensors, controller and actuators would be.

### 1.3 Scope

- **In scope:** control of the air temperature with a heater and ventilation (0–100 % each); monitoring of
  humidity, VPD, light and soil moisture; all software runs on a PC.
- **Out of scope:** CO₂, cooling or shading, real hardware, sensor noise; humidity is monitored but not
  controlled.

## 2. Methodology

### 2.1 System model

<img src="report_figures/fig1_architecture.png" width="100%" alt="System architecture">

*Figure 1. System architecture.*

- The **real dataset** is used to calibrate the **emulator**, which plays the greenhouse.
- The emulator and the **controller** are separate MQTT clients that talk only through the **Mosquitto broker**:
  - every 5 simulated minutes the emulator publishes the sensor readings (and, for the NN-MPC, a 1-hour weather
    forecast) on `greenhouse/sensors/data`;
  - the controller answers with a command on `greenhouse/actuators/control`;
  - start and end of a run are announced on `greenhouse/emulator/status`.
- **Lockstep mode:** the emulator waits for the reply to every step, so a run gives the same result however
  fast the controller is. A real-time mode (one step every N seconds) is used for live demonstrations.
- The **surrogate neural network** is trained on emulator days and the real week and is used inside the NN-MPC.

### 2.2 Data handling

The dataset [1] contains 1926 records of 33 signals with a 5-minute step: indoor air temperature and humidity,
VPD, light (PPFD and lux), soil temperature and moisture, and hourly outdoor weather from Open-Meteo [2]
(temperature, humidity, solar radiation, wind). The sensor time series were processed as follows:

| Finding | Processing |
|---|---|
| The first 137 records were made before the sensors were in the greenhouse (flat 32 °C, no light in full sun, soil moisture 0 %) | removed; 1789 records remain |
| Soil-moisture faults (< 10 %) and saturation spikes (≥ 99 %) after irrigation | flagged as invalid |
| 9 irrigation events (a rise > 15 % between two records), always 09:00–16:00 | detected; reproduced by the emulator's irrigation rule |
| VPD equals the Tetens formula [14] of temperature and humidity; lux = 54.05 × PPFD | treated as derived signals, computed the same way in the emulator |
| Outdoor weather is hourly (steps within each hour) | linearly interpolated to the 5-minute grid; solar radiation shifted −30 min (hourly mean) |

<img src="report_figures/fig2_data.png" width="85%" alt="Indoor sensors over the week">

*Figure 2. Indoor sensors over the week; grey: excluded setup period, red points: soil-sensor saturation spikes.*

### 2.3 Greenhouse emulator

The emulator is a lumped energy and water balance model per m² of floor with five states: air temperature T,
water vapour density C, floor temperature T_f (a heat store, not measured), soil temperature T_s and soil
moisture SM. Inputs are the heater u_h and the ventilation u_v (0–1) and the outdoor weather.

```
air      Cap·dT/dt    = η·I + P·u_h − (U + ρc·g)·(T − T_out) − h_f·(T − T_f) − λ·E
floor    Cap_f·dT_f/dt = h_f·(T − T_f) + h_fg·(T_ground − T_f)
soil     Cap_s·dT_s/dt = h_s·(T − T_s) + h_sg·(T_ground − T_s)
vapour   H·dC/dt      = E − g·(C − C_out)                 (condensation above 100 % RH)
water    dSM/dt       = −drainage − uptake by plants      (+ automatic irrigation)

air exchange   g = H·ACH/3600,  ACH = leak + wind·w + stack·√(T − T_out) + vent_max·u_v
transpiration  E = (a_rad·I + a_vpd·VPD)·f(SM)
light          PPFD = τ·I,  lux = 54.05·PPFD
```

I is the outdoor solar radiation, P = 300 W/m² the heater power and vent_max = 30 air changes per hour. The
equations are integrated with the fourth-order Runge–Kutta method (60 s sub-steps inside each 5-minute step).
Energy is counted in kWh for a 100 m² greenhouse.

**Calibration.** The emulator is driven by the real outdoor weather with heater and vents off, as in the real
greenhouse, and its parameters are fitted by bounded least squares (SciPy `least_squares` [8]): 15 thermal and
humidity parameters on air temperature, humidity and soil temperature, then 4 soil-water parameters on soil
moisture; the light transmission τ is a linear fit.

**Weather profiles** for the experiments: a real day (14 Sep) and three synthetic days (summer, winter, spring)
built from a daily temperature cycle, a solar arc and slowly varying random clouds, temperature and wind
(reproducible by a random seed).

### 2.4 Surrogate neural network

- **Task:** predict the state 5 minutes ahead from the current state (temperature, humidity, VPD, lux, soil
  moisture, soil temperature), the actuators (heater, ventilation) and the weather (solar radiation, outdoor
  temperature, humidity, wind): 12 inputs, 6 outputs.
- **Architecture:** a multilayer perceptron 12 → 64 → 32 → 6 with ReLU. Inputs are standardised; the network
  predicts the standardised *change* of the state, which the model adds to the current state; outputs are
  kept within physical limits (humidity 0–100 %, VPD and light ≥ 0). A 1-hour prediction is obtained by
  chaining the network 12 times (rollout); it is differentiable with respect to the actuator plan.
- **Training data:** the real week (heater and vents always off) plus 270 emulator days, because the real data
  never show the effect of the heater or the vents:
  - weather: the three synthetic profiles with random perturbations (210 days) and the six real days (60 days);
  - four control styles: random levels held 15 min – 3 h (116 days), a noisy thermostat around a random
    set-point of 17–27 °C (88), fixed-level blocks of 6 h (41), off (25);
  - steps with irrigation are excluded (irrigation is not a model input);
  - split by whole days into train / validation / test (70 / 15 / 15 %), never by single rows, to avoid
    leakage between neighbouring 5-minute records.
- **Training:** MSE loss on the standardised change, Adam [10] (learning rate 0.001, batch 64), early stopping
  with patience 20 on the validation loss; PyTorch [9].
- **Variants:** the plan's 9 inputs (without soil temperature, outdoor humidity and wind) and the extended 12
  inputs; the variant with the lower 1-hour temperature error on the validation days is selected.
- **Evaluation:** RMSE 5 minutes and 1 hour ahead on the test days, compared with the "no change" guess, and an
  actuator check (four constant actions for 1 hour in four situations, network vs emulator).

### 2.5 PID controller

A discrete PID [4] runs once per sensor message (every 5 minutes, gains in minutes):

```
e = T_target − T,   u = Kp·e + Ki·Σe·Δt + Kd·Δe/Δt,   u limited to 0–100 %
```

- **Anti-windup:** the integral is limited to ±100 % and is frozen while the output is saturated and the error
  pushes it further.
- **Variants:** heater only (the plan's baseline) and heater + a second loop that opens the vents above
  T_target + 1 °C; while the heater is on, the vents stay closed and the vent loop is reset.
- **Tuning:** grid search on 9 separate tuning days (3 synthetic profiles × 3 random weather variants), not
  used for evaluation. Criterion: the lowest mean temperature RMSE among gains for which each actuator moves on
  average at most 1 % per step (higher gains make the output oscillate). Stage 1 tunes the heater loop
  (96 combinations), stage 2 the vent loop (16 combinations).

### 2.6 NN-MPC controller

Every 5 minutes the controller finds the heater and vent plan u_0 … u_11 for the next hour that minimises

```
J = Σ_{k=0..11} [ α·E(u_k) + β·(T_{k+1} − T_target)² + γ·|u_k − u_{k−1}|² ]
```

where T_{k+1} is predicted by chaining the surrogate network over the plan and E(u_k) is the heater and fan
energy of step k in kWh. Only u_0 is applied (receding horizon [3]); the rest of the plan, shifted by one step,
is the starting point of the next optimisation.

- **Weights:** α = 1 per kWh and β = 10 per °C² (the plan's values); γ penalises actuator changes. Without it the
  optimiser switches the heater up and down from step to step. γ is tuned with the same rule and the same 9
  days as the PID.
- **Optimiser:** SciPy SLSQP [7], [8] with bounds 0–100 %. The exact gradient dJ/du is obtained from the network
  rebuilt in CasADi [6] from the PyTorch weights.
- **Weather forecast:** the weather of the next 12 steps travels in the sensor message (an ideal forecast).
- **Offset-free correction** [5]: the controller compares each new reading with its own one-step prediction
  from the previous step, adds 30 % of the difference to a temperature bias d (limited to ±0.5 °C per step) and
  adds d to every predicted step. This removes the network's steady error in closed loop.
- **Interlock:** as with the PID, the vents stay closed while the heater is on.

### 2.7 Experiment design and metrics

- **Warm start:** before every 24-hour run the day's weather is replayed for 7 days while a simple reference
  thermostat holds 22 °C, so all controllers start from the same heated greenhouse.
- **Test days:** the four weather profiles (real 14 Sep, summer, winter, spring); target 22 °C.
- **Metrics:** energy (heater, fans, total kWh); temperature RMSE from the target, maximum deviation, hours
  inside 21–23 °C, degree-hours below and above that band; actuator movement Σ|Δu|; humidity and VPD versus
  their targets; compute time per control step.

## 3. Implementation / Simulation

### 3.1 Environment

| Component | Use |
|---|---|
| Python 3.14, virtual environment, fixed package versions | all code |
| NumPy, pandas, SciPy [8] | data handling, calibration, SLSQP optimiser |
| PyTorch [9] | surrogate network: training, saving, rollout |
| CasADi [6] | the network rebuilt for fast exact gradients |
| Eclipse Mosquitto [11], paho-mqtt | MQTT broker and client |
| Matplotlib, seaborn | figures |
| pytest | 45 automated tests |

### 3.2 Project structure

```
configs/default.yaml     all settings and fitted parameters
dataset/                 the Texcoco CSV
src/utils/               configuration, dataset loading, MQTT client, metrics, plots
src/emulator/            emulator model, weather profiles, simulation, emulator MQTT node
src/models/              training data, network, training and evaluation, CasADi version
src/controllers/         PID, NN-MPC, controller MQTT node, experiment runner
scripts/                 one script per task (analysis, calibration, training, tuning, runs, comparison)
tests/                   automated tests
models/, results/        trained networks, tables and figures
```

### 3.3 Stages

| Stage | Implemented | Main scripts |
|---|---|---|
| 1. Environment, data, emulator | environment check, data analysis, emulator, calibration, weather profiles, emulator over MQTT, on/off demo thermostat | `check_env.py`, `eda_dataset.py`, `calibrate_emulator.py`, `run_emulator.py` |
| 2. Surrogate network | training data generation, two network variants, training, evaluation, actuator check | `prepare_training_data.py`, `train_surrogate.py` |
| 3. PID and experiment setup | PID with two variants, grid-search tuning, warm start, offline and MQTT runs, metrics | `tune_pid.py`, `run_pid_baseline.py`, `run_controller.py` |
| 4. NN-MPC and first comparison | NN-MPC, CasADi network, γ tuning, runs over MQTT, compute time, comparison | `tune_mpc.py`, `run_nn_mpc.py`, `compare_controllers.py` |

### 3.4 Code snippets

**Data handling — quality flags** (`src/utils/dataset.py`):

```python
df["setup_period"] = df["time"] < SETUP_END
sm = df["hum_suelo"]
rise = sm.diff()
df["soil_fault"] = sm < SOIL_FAULT_BELOW
df["soil_saturated"] = sm >= SOIL_SATURATED_FROM

jump = ((rise > IRRIGATION_JUMP) & ~df["setup_period"]
        & ~df["setup_period"].shift(1, fill_value=True))
# one irrigation can rise over two samples (e.g. 43 -> 81 -> 100 %), count it once
df["irrigation_event"] = jump & ~jump.shift(1, fill_value=False)
```

**Emulator — one 5-minute step with Runge–Kutta 4** (`src/emulator/greenhouse_emulator.py`):

```python
n = max(1, math.ceil(dt / self.max_substep_s))
h = dt / n
x = (self.T, self.C, self.Tf, self.Ts, self.SM)
for _ in range(n):  # Runge-Kutta 4
    k1, E = f(x)
    k2, _ = f(moved(x, k1, h / 2))
    k3, _ = f(moved(x, k2, h / 2))
    k4, _ = f(moved(x, k3, h))
    x = tuple(a + h / 6 * (b1 + 2 * b2 + 2 * b3 + b4)
              for a, b1, b2, b3, b4 in zip(x, k1, k2, k3, k4))
    # condensation: vapour cannot exceed 100 % relative humidity
    x = (x[0], min(max(x[1], 0.0), vapour_density(x[0], 100.0)), *x[2:])
```

**Surrogate network — prediction and 1-hour rollout** (`src/models/architecture.py`):

```python
def forward(self, x):
    delta = self.normalized_delta(x) * self.delta_std + self.delta_mean
    return torch.clamp(x[:, : self.n_state] + delta, self.out_min, self.out_max)

def rollout(self, state0, controls, weather):
    state, out = state0, []
    for k in range(controls.shape[1]):
        state = self.forward(torch.cat([state, controls[:, k], weather[:, k]], dim=-1))
        out.append(state)
    return torch.stack(out, dim=1)
```

**Training loop** (`src/models/training.py`):

```python
for epoch in range(1, epochs + 1):
    perm = torch.randperm(len(Xtr_t))
    for i in range(0, len(perm), batch):
        b = perm[i:i + batch]
        opt.zero_grad()
        loss = loss_fn(model.normalized_delta(Xtr_t[b]), Ttr[b])
        loss.backward()
        opt.step()
    # validation loss after every epoch; stop after 20 epochs without improvement
```

**PID with anti-windup** (`src/controllers/controller_pid.py`):

```python
def update(self, measurement):
    e = self.error(measurement)
    p = self.kp * e
    d = 0.0 if self.prev_error is None else self.kd * (e - self.prev_error) / self.dt
    self.prev_error = e
    integral = min(max(self.integral + self.ki * e * self.dt, -self.integral_limit),
                   self.integral_limit)
    u = p + integral + d
    winding_up = (u > self.out_max and e > 0) or (u < self.out_min and e < 0)
    if not winding_up:
        self.integral = integral
    return min(max(p + self.integral + d, self.out_min), self.out_max)
```

**NN-MPC — cost function in CasADi** (`src/controllers/controller_nn_mpc.py`):

```python
s, J, last = s0, 0, u_prev
for k in range(N):
    uk = x[2 * k:2 * k + 2]
    # one network step, then the model-error correction d on the temperature
    s = self._step(ca.vertcat(s, uk * self.u_max, w[k * n_w:(k + 1) * n_w]))
    s = ca.vertcat(s[0] + d, s[1:])
    move = ca.sumsqr(uk - last) * (first if k == 0 else 1)
    J += (self.alpha * ca.dot(uk, self.kwh) + self.beta * (s[0] - self.target) ** 2
          + self.gamma * move)
    last = uk
```

**NN-MPC — one control step** (same file):

```python
res = minimize(self.cost, self.plan, args=(s0, w.ravel(), self.bias, self._last_u), jac=True,
               method="SLSQP", bounds=[(0.0, 1.0)] * (2 * self.N),
               options={"maxiter": self.max_iterations})
plan = np.clip(res.x, 0.0, 1.0).reshape(self.N, 2)
if self.interlock:  # no ventilation while the heater is on
    plan[plan[:, 0] > INTERLOCK_LEVEL, 1] = 0.0
self.plan = np.vstack([plan[1:], plan[-1:]]).ravel()  # starting point for the next step
heater, vent = plan[0] * self.u_max
```

**Real-time loop — the controller answers each sensor message over MQTT** (`src/controllers/mqtt_node.py`):

```python
def _on_sensors(self, obs):
    heater, vent = self.controller(obs)
    step = obs.get("step")
    self.bridge.publish_actuators({"heater_power": heater, "ventilation_rate": vent,
                                   "step": step})
```

### 3.5 How to run

```powershell
pip install -r requirements.txt
python scripts/check_env.py               # packages, PyTorch, dataset, MQTT broker
python -m pytest                          # 45 tests
python scripts/calibrate_emulator.py      # emulator calibration
python scripts/prepare_training_data.py   # training data
python scripts/train_surrogate.py         # network training and evaluation
python scripts/tune_pid.py                # PID tuning
python scripts/run_pid_baseline.py        # PID on 4 weather profiles over MQTT
python scripts/tune_mpc.py                # NN-MPC gamma tuning
python scripts/run_nn_mpc.py              # NN-MPC on 4 weather profiles over MQTT
python scripts/compare_controllers.py     # comparison table and figure

# live demo in two terminals
python scripts/run_controller.py --controller nn_mpc
python scripts/run_emulator.py --warm --forecast 12 --interval 0.2
```

### 3.6 Verification

- 45 automated tests: data flags, emulator physics (heating warms, ventilation cools but not below the outdoor
  temperature, energy accounting), network (shapes, saving and loading, gradients, physical limits),
  PID formula and anti-windup, metrics on a hand-made log, the CasADi network equal to PyTorch, the NN-MPC
  gradient equal to finite differences.
- A run over MQTT in lockstep gives exactly the same commands and climate as calling the controller directly
  (tested for PID and NN-MPC); all 8 final runs received 288 of 288 commands with 0 timeouts.

## 4. Results and Discussion

### 4.1 Emulator calibration

| Variable (whole week, 1789 points) | RMSE | R² |
|---|---|---|
| Air temperature | 2.14 °C | 0.90 |
| Air humidity | 4.97 %RH | 0.90 |
| VPD | 0.42 kPa | 0.84 |
| Soil temperature | 0.36 °C | 0.94 |
| Soil moisture | 2.74 % | 0.70 |
| Light (PPFD) | 46 µmol/m²/s | 0.67 |

<img src="report_figures/fig3_calibration.png" width="68%" alt="Calibration">

*Figure 3. Measured (grey) and emulated (red) climate over the real week, heater and vents off.*

The emulator explains 90 % of the variation of the air temperature. The fitted values are physically plausible:
heat loss through the cover 9.2 W/(m²·K), typical of a single plastic film; about 44 % of the solar radiation
heats the air; 0.5–3.4 air changes per hour with closed vents. A first version without the floor heat store
fitted the week equally well but behaved like an infinite heat sink in winter (390 W/m² needed for 22 °C); the
floor store fixed this. The largest errors are short peaks on sunny afternoons, partly because the outdoor
weather is only available hourly.

<img src="report_figures/fig4_open_loop.png" width="55%" alt="Emulator without control">

*Figure 4. The emulator without control for each weather profile.*

Without control the greenhouse reaches 43 °C on the summer day and stays at 7–15 °C on the winter day, which
shows the need for both heating and ventilation.

### 4.2 Surrogate network

| Output, test days | Emulator, 5 min | Emulator, 1 h | "No change", 1 h | Real day, 1 h | "No change" real, 1 h |
|---|---|---|---|---|---|
| Temperature | 0.025 °C | 0.27 °C | 1.98 °C | 2.29 °C | 2.67 °C |
| Humidity | 0.17 % | 0.80 % | 5.35 % | 5.77 % | 7.34 % |
| VPD | 0.008 kPa | 0.07 kPa | 0.40 kPa | 0.33 kPa | 0.41 kPa |
| Soil moisture | 0.014 % | 0.14 % | 2.01 % | 0.59 % | 1.01 % |
| Soil temperature | 0.009 °C | 0.10 °C | 0.33 °C | 0.18 °C | 0.28 °C |

| Variant | Inputs | Parameters | Epochs | Temperature, 1 h | Humidity, 1 h |
|---|---|---|---|---|---|
| **Extended (selected)** | 12 | 3110 | 109 | **0.27 °C** | **0.80 %** |
| Plan | 9 | 2885 | 76 | 0.39 °C | 3.17 % |

<img src="report_figures/fig5_rollout.png" width="100%" alt="Error vs horizon">

*Figure 5. Error of chained predictions on the emulator test days versus the prediction horizon.*

<img src="report_figures/fig6_actuator_check.png" width="100%" alt="Actuator check">

*Figure 6. Actuator check: emulator (solid) and network (dashed) for four constant actions held for 1 hour.*

- The plan's criterion (temperature error 5 minutes ahead < 0.5 °C) is met with 0.025 °C.
- This criterion alone is weak: the "no change" guess already reaches 0.19 °C. After one hour of chained
  predictions the network is 7 times more accurate than that guess (0.27 vs 1.98 °C).
- The extended inputs matter most for humidity (3.17 → 0.80 % after 1 hour): indoor humidity depends on
  outdoor humidity and wind.
- In all 12 tested cases with an actuator on, the network shifts the temperature in the same direction as the
  emulator compared with "all off"; the largest error after 1 hour is 1.4 °C (full heating on a sunny spring
  noon, rare in the data). With everything off the changes are small, and in one case (summer afternoon) the
  network predicts +0.32 °C where the emulator gives −0.24 °C.
- On the real test day the 1-hour error is 2.3 °C, only somewhat better than the "no change" guess: the network
  mostly learns the emulator, whose own error against the real greenhouse is about 2 °C.
- A 1-hour chained prediction takes about 1–2 ms on the PC.

### 4.3 PID tuning and baseline

| Heater loop, mean over 9 tuning days | Kp | Ki | Kd | Mean RMSE | Winter RMSE |
|---|---|---|---|---|---|
| Plan's gains | 2 | 0.1 | 0.5 | 6.20 °C | 2.22 °C |
| Tuned, heater only | 160 | 2 | 0 | 5.27 °C | 0.15 °C |
| Tuned, + vent loop (Kp 30, Ki 0.5) | | | | 2.94 °C | 0.15 °C |

<img src="report_figures/fig7_pid_tuning.png" width="100%" alt="PID tuning">

*Figure 7. PID tuning: heater-loop RMSE over Kp × Ki (left) and a winter tuning day with the plan's and the tuned gains (right).*

The plan's gains are far too weak for this greenhouse: an error of 1 °C asks for only 2 % heating, while a
winter night needs 80–100 %; the temperature fell to 16.5 °C. The optimum is flat (Kp 120–240 and Ki 1–2 within
0.02 °C), and the derivative term brings no improvement, so the tuned controller is effectively a PI.

| Profile | Variant | Energy | RMSE | Max deviation | Hours in 21–23 °C |
|---|---|---|---|---|---|
| Winter | heater only | 502.2 kWh | 0.13 °C | 0.85 °C | 24.0 |
| Winter | heater + vents | 502.2 kWh | 0.13 °C | 0.85 °C | 24.0 |
| Spring | heater only | 174.7 kWh | 5.06 °C | 11.6 °C | 14.3 |
| Spring | heater + vents | 192.1 kWh | 2.10 °C | 5.3 °C | 16.1 |
| Real day (14 Sep) | heater only | 132.6 kWh | 6.72 °C | 14.1 °C | 13.1 |
| Real day (14 Sep) | heater + vents | 154.4 kWh | 2.64 °C | 6.0 °C | 14.7 |
| Summer | heater only | 14.0 kWh | 11.60 °C | 21.3 °C | 6.5 |
| Summer | heater + vents | 30.2 kWh | 7.65 °C | 14.6 °C | 7.8 |

<img src="report_figures/fig8_pid_spring.png" width="72%" alt="PID on a spring day">

*Figure 8. Both PID variants on the spring day: temperature, deviation from the target, heater and ventilation.*

- The heater side works on every profile: the temperature never falls below 21 °C, and in winter the PID holds
  22 °C with 0.13 °C RMSE.
- All remaining error is daytime overheating. Ventilation reduces it about 2.5 times on mild days, but vents
  cannot cool below the outdoor temperature, so on warm days no controller can reach 1 °C RMSE without cooling.
- Ventilation also costs heating energy: on the spring day the vented variant uses 10 kWh more for heating,
  because the heat vented in the afternoon is missing in the evening.

### 4.4 NN-MPC tuning

| γ | 0 | 1 | 3 | 10 | 30 | **100** | 300 |
|---|---|---|---|---|---|---|---|
| Movement of the busier actuator (%/step) | 6.11 | 1.90 | 1.92 | 1.35 | 1.01 | **0.89** | 0.79 |
| Energy (kWh/day) | 261.7 | 261.4 | 261.1 | 260.9 | 261.4 | **262.9** | 267.8 |

<img src="report_figures/fig9_mpc_tuning.png" width="100%" alt="NN-MPC tuning">

*Figure 9. NN-MPC move penalty γ, mean over the 9 tuning days.*

γ = 100 is the smallest value within the 1 % rule; the smoothing costs less than 1 % energy. γ was tuned without
the interlock (no venting while heating), which was added afterwards: the interlock closes the vents at once
when heating starts, a jump that γ cannot smooth. With the interlock the vents move 1.15 % per step on average on
the tuning days, and no value of γ meets the 1 % rule.

### 4.5 NN-MPC versus PID

| Profile | Controller | Energy | RMSE | Hours in 21–23 °C | Overheating above 23 °C |
|---|---|---|---|---|---|
| Winter | PID (heater + vents) | 502.2 kWh | 0.13 °C | 24.0 | 0 °C·h |
| Winter | NN-MPC | 502.6 kWh | 0.09 °C | 24.0 | 0 °C·h |
| Spring | PID (heater + vents) | 192.1 kWh | 2.10 °C | 16.1 | 18.8 °C·h |
| Spring | NN-MPC | 193.4 kWh | 1.98 °C | 18.1 | 16.2 °C·h |
| Real day (14 Sep) | PID (heater + vents) | 154.4 kWh | 2.64 °C | 14.7 | 27.6 °C·h |
| Real day (14 Sep) | NN-MPC | 154.7 kWh | 2.54 °C | 16.4 | 24.9 °C·h |
| Summer | PID (heater + vents) | 30.2 kWh | 7.65 °C | 7.8 | 116.6 °C·h |
| Summer | NN-MPC | 30.7 kWh | 7.63 °C | 8.6 | 115.4 °C·h |

| Total / mean over the 4 days | PID (heater + vents) | NN-MPC | Difference |
|---|---|---|---|
| Energy | 879.0 kWh | 881.4 kWh | +0.3 % |
| Temperature RMSE (mean) | 3.13 °C | 3.06 °C | −2.3 % |
| Hours in 21–23 °C | 62.6 | 67.1 | +4.5 h (+7.2 %) |
| Overheating above 23 °C | 163.0 °C·h | 156.5 °C·h | −4.0 % |
| Heater movement Σ\|Δu\| | 813 % | 575 % | −29 % |
| Humidity RMSE (mean) | 18.5 % | 18.5 % | −0.4 % |

<img src="report_figures/fig10_mpc_spring.png" width="66%" alt="NN-MPC vs PID on a spring day">

*Figure 10. NN-MPC and PID on the spring day: temperature, heater, ventilation, NN-MPC compute time and model bias.*

<img src="report_figures/fig11_comparison.png" width="100%" alt="Comparison">

*Figure 11. Energy, temperature RMSE, hours in 21–23 °C and overheating per weather profile.*

- **With the same target the NN-MPC uses the same energy as the PID** (+0.3 %) and holds the climate somewhat
  better: 4.5 more hours in the 21–23 °C band over the 4 days, 4 % less overheating and a 29 % smoother heater.
- **The gain comes from foresight.** On the spring day the NN-MPC starts opening the vents at 08:10, the PID at
  09:30. At 10:00 the NN-MPC holds 22.3 °C, the PID 23.6 °C (Figure 10). In the afternoon both are limited by the
  outdoor temperature.
- **In winter** both hold 22 °C; the NN-MPC more tightly (0.09 vs 0.13 °C) with the same energy. Without the
  model-error correction the NN-MPC held 22.2 °C instead of 22.0 °C (0.27 °C RMSE, +3 % energy); the learned
  bias is +0.10…0.17 °C per step in winter.
- **The plan's ≥ 15 % energy saving is not reached** with the same comfort target. Energy can be saved only by
  allowing a lower temperature, which is a different comfort target rather than better control.
- **Other sensors** are only monitored: heating dries the air, so humidity and VPD stay away from their targets
  for both controllers (mean humidity 45–60 %); light and soil moisture do not depend on the controller.

### 4.6 Compute time

| Controller | Mean | 95 % of steps under | Slowest step | Over 500 ms |
|---|---|---|---|---|
| PID | 0.004 ms | | 0.08 ms | 0 |
| NN-MPC (4 days × 288 steps) | 41 ms | 94 ms | 331 ms | 0 of 1152 |

The NN-MPC was measured on a laptop CPU while other applications were running; on the same machine when idle
the mean was 17 ms and the slowest step 86 ms. SLSQP needs about 15 iterations per step and converged at every
step. During development the gradient through PyTorch autograd took 629 ms per step on average (183 of 288
steps over 500 ms) against about 20 ms through CasADi, which is why the network is rebuilt in CasADi. A
Raspberry Pi 4 was not available, so the time on the target device is not yet measured.

### 4.7 Status against the plan's criteria

| Criterion | Target | Result | Status |
|---|---|---|---|
| Network accuracy (temperature, 5 min) | < 0.5 °C | 0.025 °C | met |
| Energy saving of NN-MPC vs PID | ≥ 15 % | +0.3 % at the same target | not met |
| Temperature RMSE | ≤ 1.0 °C | 0.09 °C in winter; 2.0–7.6 °C on the other days | met in winter only |
| Compute time per NN-MPC step | < 500 ms | 41 ms mean, 331 ms max (PC) | met on PC |
| Monitoring of all sensors | T, RH, VPD, light, soil moisture | all logged every step | met |

### 4.8 Limitations

- The emulator has no sensor noise; this favours the aggressive PID gain (Kp 160 %/°C), and a real
  installation would need lower gains or filtering.
- The NN-MPC receives an ideal weather forecast.
- The network mostly learns the emulator; on real data its 1-hour error is 2.3 °C.
- The comparison so far covers 4 days, one per weather profile.
- With the interlock, the NN-MPC's ventilation moves 1.1–1.2 % per step on the spring and summer days, above the
  1 % limit used for tuning.
- The compute time is measured on a PC, not on the target device.

## 5. Conclusion

### 5.1 Summary of findings

All four stages are implemented and tested: a calibrated greenhouse emulator, a surrogate neural network, a
tuned PID baseline and an NN-MPC controller, connected through an MQTT loop like a real installation.

- The emulator reproduces the real week with 2.1 °C temperature RMSE (R² 0.90).
- The network predicts the temperature 5 minutes ahead with 0.025 °C error and 1 hour ahead with 0.27 °C.
- The tuned PID holds 22 °C in winter within 0.13 °C; on warm days both controllers are limited by the missing
  cooling.
- With the same instruction the NN-MPC uses the same energy as the PID (+0.3 %) and keeps the climate somewhat
  steadier (+7 % hours in the comfort band, −4 % overheating, a 29 % smoother heater), thanks to foresight.
- The plan's ≥ 15 % energy saving is not reached at equal comfort; the compute time fits the 500 ms budget on a PC.

### 5.2 Potential improvements and planned work

1. **Full comparison and final report:** more test days (more synthetic days and all real days of the week),
   energy at equal comfort, prediction horizons of 0.5–3 hours.
2. **Weather of Kyrgyzstan:** weather profiles from historical Open-Meteo data [2] for Bishkek, Osh, Naryn and
   Cholpon-Ata (January, April, July).
3. **Comfort band and day/night tariff:** a 21–23 °C band for both controllers and cheaper night electricity,
   where the NN-MPC can pre-heat the floor heat store.
4. **Swappable greenhouse model:** one interface for the own emulator and an established open model, GreenLight
   [13] (based on [12]), to check that the conclusions do not depend on the model.
5. **Robustness:** sensor noise, actuator delays, model mismatch.
6. **Further options:** humidity and VPD in the NN-MPC objective; cooling or shading; other networks (LSTM,
   wider MLP); the interlock inside the optimisation instead of after it; measurement on a Raspberry Pi 4.

## 6. References

1. devdope. *Smart Greenhouse Climate Dataset.* Kaggle. https://www.kaggle.com/datasets/devdope/smart-greenhouse-climate-dataset
2. Open-Meteo. *Free weather API, historical weather data.* https://open-meteo.com
3. J. B. Rawlings, D. Q. Mayne, M. Diehl. *Model Predictive Control: Theory, Computation, and Design,* 2nd ed. Nob Hill Publishing, 2017.
4. K. J. Åström, T. Hägglund. *Advanced PID Control.* ISA, 2006.
5. G. Pannocchia, J. B. Rawlings. Disturbance models for offset-free model-predictive control. *AIChE Journal,* 49(2), 2003.
6. J. A. E. Andersson, J. Gillis, G. Horn, J. B. Rawlings, M. Diehl. CasADi: a software framework for nonlinear optimization and optimal control. *Mathematical Programming Computation,* 11, 2019.
7. D. Kraft. *A software package for sequential quadratic programming.* DFVLR-FB 88-28, 1988.
8. P. Virtanen et al. SciPy 1.0: fundamental algorithms for scientific computing in Python. *Nature Methods,* 17, 2020.
9. A. Paszke et al. PyTorch: an imperative style, high-performance deep learning library. *NeurIPS,* 2019.
10. D. P. Kingma, J. Ba. Adam: a method for stochastic optimization. *ICLR,* 2015.
11. R. A. Light. Mosquitto: server and client implementation of the MQTT protocol. *Journal of Open Source Software,* 2(13), 2017.
12. B. H. E. Vanthoor, C. Stanghellini, E. J. van Henten, P. H. B. de Visser. A methodology for model-based greenhouse design: Part 1, a greenhouse climate model for a broad range of designs and climates. *Biosystems Engineering,* 110(4), 2011.
13. D. Katzin, S. van Mourik, F. Kempkes, E. J. van Henten. GreenLight – an open source model for greenhouses with supplemental lighting. *Biosystems Engineering,* 194, 2020.
14. O. Tetens. Über einige meteorologische Begriffe. *Zeitschrift für Geophysik,* 6, 1930.
