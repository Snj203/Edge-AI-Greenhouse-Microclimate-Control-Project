# Edge-AI Greenhouse Microclimate Control Using NN-MPC

**Final report**

Minbaev Sanzhar, COMSE-23<br>
Source code: <https://github.com/Snj203/Edge-AI-Greenhouse-Microclimate-Control-Project>

---

## Summary

A neural-network model predictive controller (NN-MPC) and a PID controller were compared on a calibrated greenhouse emulator connected over MQTT. The comparison covers 27 days: synthetic weather, real days of a Mexican greenhouse and real 2024 weather of four Kyrgyz cities.

- **At a fixed set-point no controller can save energy.** Holding 22 °C, the NN-MPC uses +0.5 % energy; at most 0.1 % could be saved. It holds the climate better: −26 % cold-side error and −24 % heater movement.
- **With temperature integration the NN-MPC saves energy.** The goal is a daily mean ≥ 22 °C within 18–27 °C, and the NN-MPC uses its forecast to let the sun heat.
  - Against the best day/night PID it saves 10.1 %: 25 of 26 days, 95 % CI −33…−18 kWh/day.
  - Against the 22 °C PID it saves 13.5 %.
- **The emulator is a sound test bed.**
  - Its error is 2.32 °C on held-out days and 2.16 °C on fitted days.
  - Its parameters are plausible.
  - The saving holds at −13.0…−13.5 % under ±30 % parameter changes.
- **Real time:** a step takes 20 ms on average (95 ms at most); temperature integration takes 103 ms (372 ms at most). The budget is 500 ms, with 0 MQTT timeouts.
- **The plan's ≥ 15 % saving** is reached on some day groups only. Against the 22 °C PID it is −17 % on the standard days and −48 % on the real Texcoco days. On average it is −10 % to −13.5 %.

## 1. Introduction

### 1.1 Problem description

A greenhouse must be heated at night and ventilated by day. Heating is its largest running cost, and the climate decides the crop. The real greenhouse used here (Texcoco, Mexico, one week of September 2025, no climate control) was below 20 °C 55 % of the time and above 24 °C 32 % of the time.

A PID controller reacts to an error that already exists and cannot see the coming sun. Model predictive control (MPC) plans heating and ventilation over the next hours with a model and applies only the first step. Here the model is a neural network (NN-MPC).

**Research question:** how does NN-MPC compare to PID control in energy efficiency and climate stability?

### 1.2 Objectives

1. Build an emulator calibrated on the real data and validate it.
2. Train a network that predicts 5 min ahead with < 0.5 °C error.
3. Tune a PID baseline.
4. Build an NN-MPC with a step < 500 ms (the edge budget).
5. Compare energy and stability. The plan's targets are ≥ 15 % saving and an RMSE ≤ 1 °C.
6. Connect the parts over MQTT.
7. Evaluate on Kyrgyz weather.

### 1.3 Scope

**In scope:**
- air temperature control with a heater and vents (0–100 % each);
- monitoring of humidity, VPD, light and soil;
- software on a PC.

**Out of scope:**
- CO₂, cooling, shading and humidity control;
- real hardware;
- sensor noise and actuator delays.

### 1.4 Since the midterm

New since the midterm:
- Kyrgyz weather;
- 27 days instead of 4, with paired statistics;
- a warm start per controller;
- band and temperature-integration goals;
- a day/night PID;
- a network retrained on heated greenhouses;
- emulator validation.

The heater was raised from 300 to 500 W/m² (2.3) and everything was re-tuned, so the midterm's numbers are superseded.

## 2. Methodology

### 2.1 System model

```
Texcoco dataset → calibration → emulator ⇄ Mosquitto broker (MQTT) ⇄ controller (PID or NN-MPC)
emulator days → training data → surrogate network → inside the NN-MPC
```

**Messages:**
- Every 5 simulated minutes the emulator publishes the sensors on `greenhouse/sensors/data`. For the NN-MPC the message also carries the forecast for the horizon.
- The controller answers on `greenhouse/actuators/control`.
- `greenhouse/emulator/status` announces the start and end of a run.

**Modes:** in lockstep mode the emulator waits for every reply, so the result does not depend on the controller's speed. A real-time mode is used for demos.

### 2.2 Data handling

**Texcoco dataset** [1]: 1926 records of 33 signals at a 5-min step, with hourly outdoor weather. Over the clean week:

| Signal | Range |
|---|---|
| Indoor air | 13.6–40.4 °C |
| Humidity | 32–93 % |
| Soil temperature | 15.8–21.9 °C |
| PPFD | 0–342 µmol/m²/s |

At night the house was on average 4.0 °C warmer than outside.

| Finding | Processing |
|---|---|
| 137 records before the sensors were in place (flat 32 °C, no light in sun) | removed → 1789 records, 6 days |
| Soil-moisture faults (< 10 %) and spikes (≥ 99 %) after irrigation | flagged invalid |
| 9 irrigations (rise > 15 %), always 09:00–16:00 | reproduced by the emulator |
| VPD = Tetens [14] of T and RH; lux = 54.05 × PPFD | derived signals |
| Hourly weather | interpolated to 5 min; radiation shifted −30 min |

**Kyrgyz weather** comes from the Open-Meteo archive [2], which is based on ERA5 [15]. It covers Bishkek, Osh, Naryn (2040 m) and Cholpon-Ata, in January, April and July. 2023 is used for training and tuning, 2024 for evaluation.

The variables are air temperature, humidity, radiation, wind and deep-soil temperature; the emulator's ground temperature is the daily mean at 100–255 cm.

The evaluation day of each city and month is the one whose mean is closest to the month's median: 12 days. Their outdoor means run from −4.2 °C (Naryn, 9 Jan, minimum −10.3 °C) to 25.4 °C (Osh, 20 Jul).

### 2.3 Greenhouse emulator

A lumped energy and water balance per m². It has five states: air T, vapour C, floor heat store T_f (not measured), soil T_s and soil moisture SM. It is integrated with Runge–Kutta 4 in 60 s sub-steps and counts energy for 100 m².

```
air      Cap·dT/dt     = η·I + P·u_h − (U + ρc·g)·(T − T_out) − h_f·(T − T_f) − λ·E
floor    Cap_f·dT_f/dt = h_f·(T − T_f) + h_fg·(T_ground − T_f)
soil     Cap_s·dT_s/dt = h_s·(T − T_s) + h_sg·(T_ground − T_s)
vapour   H·dC/dt       = E − g·(C − C_out)                (condensation above 100 % RH)
water    dSM/dt        = −drainage − uptake               (+ automatic irrigation)
g = H·ACH/3600,  ACH = leak + wind·w + stack·√(T − T_out) + vent_max·u_v,  E = (a_rad·I + a_vpd·VPD)·f(SM)
```

**Calibration** uses the real weather with the heater and vents off. Bounded least squares (SciPy [8]) fits 15 thermal and humidity parameters, then 4 soil-water parameters.

**Actuators are assumed,** because the house was never heated: 30 air changes/h, fans 10 W/m², heater 500 W/m². The fitted cover needs (9.22 + 0.46) W/(m²·K) × (22 + 26.6) K ≈ 470 W/m² at the coldest training hour (Bishkek, January 2023).

The midterm's 300 W/m² could not hold 22 °C on any Kyrgyz January night. On Naryn, 9 Jan, both controllers would run it at 100 % for 18.5 h, and the air would fall to 13.6 °C (`scripts/winter_capacity.py`).

**Validation:**
- leave-one-day-out cross-validation;
- plausibility against references [16]–[18];
- ±30 % changes of heater power, ventilation, floor capacity and cover loss in the emulator only. This also tests model mismatch.

**Weather profiles:** real Texcoco and Kyrgyz days, and three synthetic profiles (summer, winter, spring) with a seed.

### 2.4 Surrogate neural network

**Model:**
- An MLP 12 → 64 → 32 → 6 with ReLU and 3110 parameters.
- **Inputs:** 6 states, 2 actuators and 4 weather values.
- **Output:** the standardised change of the state 5 min ahead, kept within physical limits.
- Over a horizon the network is chained.

**Data:** 450 emulator days plus the real days. The real data never show a heater.
- **Emulator days:** 210 synthetic, 60 with Texcoco weather and 180 Kyrgyz 2023 days.
- **Control:** random levels, a noisy thermostat, blocks, and off.
- **Warm start:** 70 % of the days start from a house heated for 5 days at 18–24 °C. The floor store is not a network input.

**Split:**
- emulator days: 313 / 67 / 70 whole days for training, validation and test;
- real days: validation 16 Sep, test 14 and 17 Sep;
- evaluation-day weather is never used in training.

**Training:** MSE, Adam [10] (lr 0.001, batch 64), early stopping, PyTorch [9]. The 12 inputs beat the plan's 9.

### 2.5 PID controller

```
e = T_set − T,   u = Kp·e + Ki·Σe·Δt + Kd·Δe/Δt,   0–100 %, every 5 min
```

**Mechanics:**
- **Anti-windup:** the integral is limited to ±100 % and frozen while the output is saturated.
- **Vents:** a second loop opens the vents above the vent set-point.
- **Interlock:** the vents stay closed while the heater is on.

**Variants:**
- 22 °C with vents above 23 °C;
- a band: heat to 21 (21.5) °C, vents above 23 °C;
- a day/night schedule for TI: S_night, or S_day when the sun is above 20 W/m²; vents above 26.5 °C.

**Tuning:** grid search on 12 tuning days that are not evaluation days.
- **Gains:** the lowest RMSE with actuator movement ≤ 1 %/step.
- **Schedule:** the least energy with a daily mean ≥ 22 °C and a minimum ≥ 18 °C on every tuning day.

### 2.6 NN-MPC controller

Every 5 min the controller minimises over an N-step plan; only the first step is applied (receding horizon [3]):

```
J = Σ_k [ α·E(u_k) + β·D(T_k) ] + γ·Σ_blocks |u_b − u_{b−1}|²   (+ TI term)
```

| Objective | D(T) | Horizon | Use |
|---|---|---|---|
| `track` | (T − 22)² | 1 h, 12 steps | hold 22 °C |
| `band` | (outside 21–23 °C)² | 1 h | comfort band |
| `ti` | (outside 18–27 °C)², β = 100 | 6 h, 12 blocks of 30 min | daily mean ≥ 22 °C |

- **Temperature integration (TI)** [19]: plants respond to the daily mean. The TI term is λ·max(0, 22 − T̄_day)² with λ = 2000.
  - T̄_day averages the temperatures measured since midnight and those predicted for the rest of today. Anything beyond the horizon counts as 22 °C.
  - The PID schedule meets the same requirement.
- **Weights:** α = 1/kWh and β = 10/°C², as in the plan. γ is tuned by the PID's 1 % rule. 30-min blocks keep TI at 24 variables, as for the 1-h plan.
- **Optimiser:** SLSQP [7], [8], bounds 0–100 %. The exact gradient comes from the network rebuilt in CasADi [6].
- **Forecast:** ideal; the future weather travels in the message.
- **Offset-free correction** [5]: 30 % of each one-step prediction error is added to a bias (≤ ±0.5 °C per step). The bias is added to the prediction.
- **Interlock:** as in the PID.

### 2.7 Experiment design and metrics

- **27 days:**
  - standard (4): Texcoco 14 Sep and 3 synthetic profiles with seed 0, the midterm days;
  - synthetic (9);
  - Texcoco (2): 16 and 17 Sep;
  - Kyrgyz (12).
- **Warm start:** before each run, 7 days of the same weather with a thermostat at the controller's own set-point. Otherwise one controller would get the floor's stored heat for free. TI controllers start at 22 °C.
- **Pairs with the same goal:**
  - hold 22 °C: `pid_heat_vent` / `nn_mpc`;
  - band 21–23 °C: `pid_band` / `nn_mpc_band`;
  - band 21.5–23 °C;
  - TI: `pid_ti` / `nn_mpc_ti`.
- **For reference only:** PID at 22 °C against NN-MPC in the band (unequal comfort), and TI against the 22 °C PID.
- **Metrics:**
  - energy;
  - RMSE from 22 °C, split into the cold and warm side;
  - hours in 21–23 °C;
  - degree-hours;
  - actuator movement Σ|Δu|;
  - TI shortfall and limits;
  - heater saturation;
  - compute time.
- **Statistics:** totals, a bootstrap 95 % CI of the mean daily difference (5000 resamples) [20] and days won. A day with a heater at ≥ 99 % for over 1 h is left out of energy totals, because it shows the heater's limit, not the controller's.
- **Real time:** the 4 standard days of the six main controllers ran over MQTT, one at a time, on an idle PC. All other runs were parallel direct calls.

## 3. Implementation / Simulation

### 3.1 Environment

| Package | Use |
|---|---|
| Python 3.14 (venv) | everything |
| NumPy, pandas, SciPy [8] | data and SLSQP |
| PyTorch [9] | the network |
| CasADi [6] | gradients |
| Mosquitto [11], paho-mqtt | MQTT |
| Open-Meteo [2] | weather |
| Matplotlib | figures |
| pytest | tests |

### 3.2 Project structure

```
configs/default.yaml        settings, fitted parameters, tuned gains, evaluation days
dataset/, data/weather/kg/  Texcoco CSV; Open-Meteo files of 4 Kyrgyz cities
src/emulator/  src/models/  emulator and weather profiles; training data, network, CasADi version
src/controllers/            PID, NN-MPC, MQTT node, experiment runner      src/utils/  config, metrics, MQTT
scripts/  tests/            one script per task; 61 tests       models/, results/  networks, tables
```

### 3.3 Stages

| Stage | Implemented |
|---|---|
| 1. Data, emulator | data analysis, emulator, calibration, weather profiles, MQTT node |
| 2. Network | training data, two variants, training, actuator check |
| 3. PID, setup | PID variants, grid tuning, warm start, MQTT and offline runs, metrics |
| 4. NN-MPC | CasADi network, γ tuning, MQTT runs, compute time |
| 5. Real weather | Open-Meteo download, Kyrgyz profiles, retraining |
| 6. Comparison | 27 days, band and TI goals, PID schedule, statistics, horizon study |
| 7. Validation | cross-validation, ±30 % sensitivity, closed-loop rollouts |
| 8. Results | tables, report, presentations |

### 3.4 Code snippets

**NN-MPC cost in CasADi with control blocks and the TI term** (`src/controllers/controller_nn_mpc.py`):

```python
s, J, last, t_sum = s0, 0, u_prev, 0
for k in range(N):
    b = k // self.block                       # the actuator level of block b is held for `block` steps
    uk = x[2 * b:2 * b + 2]
    s = self._step(ca.vertcat(s, uk * self.u_max, w[k * n_w:(k + 1) * n_w]))   # one network step
    if k < self.bias_steps:
        s = ca.vertcat(s[0] + d, s[1:])       # offset-free correction of the temperature
    if k % self.block == 0:                   # a new actuator level starts here
        J += self.gamma * ca.sumsqr(uk - last) * (first if k == 0 else 1)
        last = uk
    J += self.alpha * ca.dot(uk, self.kwh) + self.beta * self._deviation(s[0])
    t_sum += mask[k] * s[0]                   # predicted temperatures that are still today
if self.objective == "ti":
    mean = (past_sum + t_sum) / n_req         # today's mean: measured since midnight + predicted
    J += self.ti_weight * ca.fmax(self.ti_mean - mean, 0) ** 2
return ca.Function("mpc_cost", [x, s0, w, d, u_prev, first, past_sum, mask, n_req], [J, ca.gradient(J, x)])
```

**One NN-MPC step** (same file):

```python
res = minimize(self.cost, self.plan, args=(s0, w.ravel(), self.bias, self._last_u, past_sum, mask, n_req),
               jac=True, method="SLSQP", bounds=[(0.0, 1.0)] * (2 * self.n_blocks),
               options={"maxiter": self.max_iterations})
plan = np.clip(res.x, 0.0, 1.0).reshape(self.n_blocks, 2)
if self.interlock:  # no ventilation while the heater is on
    plan[plan[:, 0] > INTERLOCK_LEVEL, 1] = 0.0
heater, vent = plan[0] * self.u_max
```

**PID with a day/night schedule and the interlock** (`src/controllers/controller_pid.py`):

```python
def compute(self, obs):
    t = obs["temperature"]
    if self.schedule:
        night, day, threshold = self.schedule
        self.heater.setpoint = day if obs.get("solar_radiation", 0.0) > threshold else night
    heater = self.heater.update(t)
    if self.vent is None:
        return heater, 0.0
    if heater > 0.0:
        self.vent.reset()  # no venting while heating; the vent loop starts afresh next time
        return heater, 0.0
    return heater, self.vent.update(t)
```

**Real-time loop: the controller answers each sensor message** (`src/controllers/mqtt_node.py`):

```python
def _on_sensors(self, obs):
    heater, vent = self.controller(obs)
    self.bridge.publish_actuators({"heater_power": heater, "ventilation_rate": vent, "step": obs.get("step")})
```

**Bootstrap CI of the mean daily difference** (`scripts/run_comparison.py`):

```python
def bootstrap_ci(x, n=5000, seed=0):
    rng = np.random.default_rng(seed)
    means = rng.choice(x, size=(n, len(x)), replace=True).mean(axis=1)
    return float(np.percentile(means, 2.5)), float(np.percentile(means, 97.5))
```

### 3.5 How to run

```powershell
pip install -r requirements.txt; python scripts/check_env.py; python -m pytest tests   # 61 tests
python scripts/calibrate_emulator.py --cv     # then prepare_training_data.py, train_surrogate.py
python scripts/tune_pid.py                    # then tune_pid_ti.py, tune_mpc.py
python scripts/run_comparison.py              # 27 days x all controllers, MQTT, statistics (~20 min)
python scripts/sensitivity.py                 # +-30 % emulator parameters (~8 min); winter_capacity.py (~1 min)
python scripts/run_controller.py --controller nn_mpc                # live demo, terminal 1
python scripts/run_emulator.py --warm --forecast 12 --interval 0.2  # terminal 2
```

### 3.6 Verification

**61 automated tests** check:
- data flags;
- emulator physics and energy accounting;
- Open-Meteo parsing;
- the network (shapes, gradients, limits);
- the PID (anti-windup, schedule);
- metrics on a hand-made log;
- CasADi equal to PyTorch;
- every NN-MPC gradient equal to finite differences;
- TI across midnight;
- the warm start;
- evaluation days never being tuning days.

**MQTT equals direct calls:** a lockstep MQTT run gives exactly the same commands as a direct run.

**MQTT runs:** all 24 received 288 of 288 commands.

## 4. Results and Discussion

### 4.1 Is the emulator valid?

**Calibration on the week** (1789 points):

| Variable | RMSE | R² |
|---|---|---|
| Air temperature | 2.14 °C | 0.90 |
| Humidity | 4.97 %RH | 0.90 |
| VPD | 0.42 kPa | 0.84 |
| Soil temperature | 0.36 °C | 0.94 |
| Soil moisture | 2.74 % | 0.70 |
| PPFD | 46 µmol/m²/s | 0.67 |

<img src="report_figures/fig03_calibration.png" width="66%" alt="Calibration of the emulator on the measured week">

*Figure 1. Measured (grey) and emulated (red) climate over the real week, heater and vents off; outdoor air
dashed.*

**Cross-validation:**
- The per-day RMSE is 1.8–2.5 °C when a day is in the fit and 2.0–2.6 °C when it is left out; on average 2.16 against 2.32 °C. The fit does not over-fit.
- The parameters move ≤ ±20 % between folds, except the leakage (0.91–1.39×) and the unmeasured floor capacity (0.41–1.21×).
- The ≈ 2 °C error comes from sunny-afternoon peaks that a one-zone model with hourly weather cannot follow. It is the same for both controllers.

**Plausibility:**

| Parameter | Value | Reference | Verdict |
|---|---|---|---|
| Cover loss (fit) | 9.22 W/(m²·K) of floor | single film 7.4–9.3 per floor m² [16], [17] | plausible |
| Leakage (fit) | 0.46 1/h | 0.5–4 1/h [21] | plausible |
| Air-node capacity (fit) | 128 kJ/(m²·K) | air alone 3.6 | includes plants and structure |
| Floor store (fit) | 2.48 MJ/(m²·K) | ≈ 1 m of moist soil | high → sensitivity |
| Solar gain (fit) | 44 % | transmission 60–80 % | plausible |
| Ventilation (assumed) | 30 air changes/h | design ≈ 60/h [18] | conservative |
| Heater (assumed) | 500 W/m² | U·ΔT ≈ 470 at −26.6 °C | consistent |

**Sensitivity** (±30 % in the emulator only; 4 days):

| Emulator change | Hold 22 °C: NN-MPC vs PID | TI: NN-MPC vs PID schedule |
|---|---|---|
| nominal | +0.39 % | −13.2 % |
| heater ×0.7 / ×1.3 | +0.38 / +0.42 % | −13.3 %* / −13.0 % |
| ventilation ×0.7 / ×1.3 | +0.37 / +0.46 % | −13.2 / −13.5 % |
| floor capacity ×0.7 / ×1.3 | +0.38 / +0.39 % | −13.2 / −13.4 % |
| cover loss ×0.7 / ×1.3 | +0.57 / +0.24 % | −13.1 / −13.2 % |

\* The weaker heater saturates the PID schedule's morning jump for 1.1–1.25 h on 2 days; with the saturation rule the saving is −26 %.

Neither conclusion changes sign. With a 30 % model mismatch the NN-MPC keeps the daily mean within 0.02 °C of 22 °C. The cover loss changes the absolute energy by ±21 %, but not the comparison.

### 4.2 Surrogate network

| Temperature RMSE | 5 min | 1 h (chained) | "No change", 1 h |
|---|---|---|---|
| Emulator test days | 0.049 °C | 0.51 °C | 2.19 °C |
| Kyrgyz emulator days | | 0.60 °C | |
| Real days (14, 17 Sep) | 0.42 °C | 2.13 °C | 3.05 °C |

- **The 5-min error meets the target:** 0.049 °C against < 0.5 °C.
- **The 1-h error is higher than at the midterm** (0.27 °C), because the test set now includes heated houses and Kyrgyz winters.
- **12 inputs beat 9:** 0.51 against 0.57 °C.
- **Actuator check:** with each of 4 actions held for 1 h in 4 situations, the network moves the temperature the same way as the emulator in all 12 cases with an actuator on. The largest error is 0.70 °C.
- **Speed:** a 1-h rollout takes ≈ 2 ms.

**Closed loop** (324 starts from the PID runs, with the applied actions):

| RMSE at the horizon's end | 1 h | 3 h | 6 h | 12 h |
|---|---|---|---|---|
| Cold-start training (earlier) | 0.97 °C | 1.48 °C | 1.41 °C | 1.60 °C |
| **Warm-start training (current)** | **0.42 °C** | **0.73 °C** | **0.96 °C** | 2.25 °C |

- **The first network missed the hidden warm floor.** It under-predicted the heated house: the bias was −0.84 °C at 1 h.
- **Retraining halves the error up to 6 h,** and the bias falls to −0.24 °C.
- **Beyond 6 h the error grows fast,** so a 12-h TI horizon was rejected.

### 4.3 Controller tuning

**PID** (heater Kp 120 %/°C, Ki 4 %/(°C·min), Kd 0; vents Kp 100, Ki 4):
- **Grid:** 96 heater combinations (Kp 10–400, Ki 0.1–4, Kd 0 or 100) and 16 for the vents.
- **The optimum is flat:** 20 of 54 admissible combinations are within 0.05 °C of the best.
- **Kd does not help:** its best result is 0.003 °C worse, so the controller is a PI.
- **The plan's gains (2 / 0.1 / 0.5) are too weak:** 1 °C of error asks for 2 % heat, while a winter night needs 50–80 %, so the air fell below 17.5 °C. The tuned loop holds 22 °C with 0.06 °C RMSE.

**γ of the NN-MPC:**

| γ | 0 | 1 | 3 | 10 | **30** | 100 | 300 |
|---|---|---|---|---|---|---|---|
| Busier actuator, %/step | 2.85 | 1.67 | 1.35 | 1.20 | **0.85** | 0.75 | 0.70 |
| Energy, kWh/day | 308.5 | 308.7 | 310.2 | 310.6 | **311.0** | 313.0 | 316.2 |

γ = 30 is the smallest value within the 1 % rule; smoothing costs 0.8 % energy.

**PID schedule for TI:** of 72 grid points, 20.5 °C at night and 24.5 °C by day is the cheapest valid one, at 298.1 kWh/day against 302.7 for a constant 22 °C (−1.5 %).

### 4.4 Holding a fixed set-point: no energy to save

<img src="report_figures/fig09_energy_overview.png" width="78%" alt="Total energy of each pair of controllers">

*Figure 2. Total energy of each pair with the same goal over the same 26 days (the heater-saturated day left
out). Only temperature integration separates the controllers.*

| 27 days | PID 22 °C | NN-MPC 22 °C | Difference | 95 % CI per day |
|---|---|---|---|---|
| Energy | 7725 kWh | 7761 kWh | **+0.47 %** (lower on 6 of 27) | +0.9 … +1.9 kWh |
| Cold-side RMSE | 0.040 °C | 0.029 °C | **−26 %** | −0.011 … −0.002 °C |
| Degree-hours above 22 °C | 1060 | 1001 | −5.6 % | −2.9 … −1.5 |
| Hours in 21–23 °C (of 648) | 470.0 | 493.9 | **+5.1 %** | +0.6 … +1.2 h |
| Heater / vent movement | 4372 / 3720 % | 3337 / 5937 % | **−24 %** / +60 % | |
| Total RMSE from 22 °C | 3.73 °C | 3.71 °C | −0.4 % | |

**Other bands:**
- 21–23 °C: +0.49 % energy, −29 % degree-hours below 21 °C, −23 % heater movement;
- 21.5–23 °C: +0.37 %.

**Spread:**
- Per day, the difference runs from −0.04 % (winter) to +8 % (synthetic summer) (Figure 3, left).
- On one winter day the PID uses 503.7 kWh and the NN-MPC 503.4 kWh.

**Why there is nothing to save:**
- At 22 °C the heater replaces UA·(22 − T_out) minus the sun, whatever the controller.
- The PID is below 22 °C by only 7.5 °C·h over 27 days. At UA ≈ 0.97 kW/K that is ≈ 7 kWh: 0.1 %, the most any controller could save.
- The NN-MPC holds tighter and vents earlier, because it sees the sun coming. Its extra ≈ 36 kWh are ≈ 19 kWh of heat and ≈ 16 kWh of fans; in summer it uses 6–8 % more, mostly fans.

**Energy against comfort** (27 days; degree-hours below 22 °C in brackets):

| Set-point | 22 °C | 21.5 °C | 21 °C |
|---|---|---|---|
| PID | 7725 kWh (7.5) | 7330 kWh (207) | 6950 kWh (406) |
| NN-MPC tracking | 7761 kWh (6.7) | 7392 kWh (236) | 7031 kWh (465) |
| NN-MPC band to 23 °C | | 7357 kWh (208) | 6984 kWh (413) |

Each 0.5 °C lower set-point saves ≈ 5 %, and at equal comfort the PID is at or below the NN-MPC.

**The plan-style pair is unequal.** The NN-MPC in the band against the PID at 22 °C gives −9.6 %. But its mean is 22.9 °C instead of 23.6 °C, with 413 instead of 7.5 °C·h below 22 °C. It is shown for reference only.

### 4.5 Temperature integration: the NN-MPC saves 10–13.5 %

Both TI controllers must keep the daily mean ≥ 22 °C within 18–27 °C. Naryn, 9 Jan, is left out of the energy totals, because both TI controllers had the heater saturated for 1.5 and 4 h.

| 26 days (27 for comfort) | PID schedule | **NN-MPC TI** | PID 22 °C |
|---|---|---|---|
| Energy | 6627 kWh | **5959 kWh** | 6892 kWh |
| NN-MPC TI against it | **−10.1 %**, 25 of 26, CI −33.2 … −18.4 kWh/day | | **−13.5 %**, 26 of 26, CI −46.7 … −25.1 |
| Largest daily-mean shortfall | 0.126 °C | **0.018 °C** | 0.017 °C |
| Minimum temperature | 19.76 °C | 17.85 °C | 21.23 °C |
| Degree-hours above 23 °C | 1265 | **1096** | 843 |
| Heater movement | 11 425 % | **4362 % (−62 %)** | 4372 % |

| Day group | Days | vs PID schedule | vs PID 22 °C |
|---|---|---|---|
| Standard | 4 | −11.5 % | **−17.1 %** |
| Synthetic | 9 | −9.0 % | −11.8 % |
| Real Texcoco | 2 | **−35.8 %** | **−47.7 %** |
| Kyrgyzstan 2024 | 11 | −8.4 % (10 of 11) | −10.6 % (11 of 11) |

**Per day** the saving against the schedule runs from −38 % (sunny days) to +5 % (Figure 3, right). The only loss is Bishkek, 7 Jul: 29.7 against 28.2 kWh, on a hot day with almost no heating.

<img src="report_figures/fig14_savings_per_day.png" width="92%" alt="Energy of NN-MPC relative to PID per day">

*Figure 3. Energy of the NN-MPC relative to the PID on each evaluation day: holding 22 °C (left) and temperature
integration against the PID schedule (right). Negative = the NN-MPC uses less.*

**Example days** (NN-MPC / PID schedule / PID 22 °C):
- Texcoco, 14 Sep: 85 / 123 / 153 kWh;
- Bishkek, 8 Apr: 218 / 269 / 289 kWh (Figure 4).

<img src="report_figures/fig13_ti_day_bishkek.png" width="66%" alt="Temperature integration, Bishkek 8 April 2024">

*Figure 4. Temperature integration on a real April day in Bishkek: the NN-MPC lets the night cool to 18 °C before
the sun comes; the PID schedule heats to 24.5 °C at first light. The midnight pre-heating is visible on the left.*

**Where the saving comes from:**
1. **The sun is free heat, and the NN-MPC knows when it comes.** It lets the night cool to 18 °C before a sunny day. The schedule jumps to 24.5 °C at first sun, runs the heater at 100 % at ≈ 06:30 and vents the surplus at noon.
2. **The schedule over-delivers.** It must be safe without knowing the weather, so on sunny days its daily mean is 23.2–23.5 °C, against 22.4–22.6 °C for the NN-MPC.
3. **A cooler night loses less heat.**

**Season matters.** On cloudy winter days the saving is 1–3 %, because there is little sun to integrate.

| Kyrgyz month | Demand, kWh/day | TI saving vs schedule |
|---|---|---|
| January | 530–830 | 1–3 % |
| April | 180–420 | Bishkek 19 %, Cholpon-Ata 20 %, Osh 18 %, Naryn 12 % |
| July | 20–150 | Naryn 12 %, Cholpon-Ata 36 % |

**Weakness: pre-heating at midnight.** At midnight the NN-MPC heats to 24–25 °C and then cools to 18 °C before dawn. Its 6-h horizon does not yet see the sun, and the rest of the day counts as 22 °C. A longer horizon needs a network that is accurate beyond 6 h.

**Requirement:**
- The NN-MPC keeps the daily mean within 0.02 °C every day. The schedule misses it by up to 0.13 °C on 3 days, which favours the PID.
- The 18 °C limit is a steep penalty, not a hard constraint. It is touched on 13 of 27 days, by ≤ 0.15 °C (0.44 °C·h in total).
- Hours outside 18–27 °C are equal (84.1 against 83.3 h): summer afternoons that no controller can fix without cooling.

### 4.6 Real-time operation

| Over MQTT (4 standard days) | Mean | 95 % under | Slowest | Over 500 ms |
|---|---|---|---|---|
| PID | < 0.1 ms | < 0.1 ms | 0.5 ms | 0 |
| NN-MPC, hold 22 °C (1 h) | 20.1 ms | 40.6 ms | 95 ms | 0 |
| NN-MPC, band (1 h) | 19.1 ms | 38.0 ms | 91 ms | 0 |
| NN-MPC, TI (6 h) | 102.6 ms | 223 ms | 372 ms | 0 |

| Horizon (4 standard days) | 0.5 h | 1 h | 2 h |
|---|---|---|---|
| Energy | 891.1 kWh | 889.8 kWh | 890.3 kWh |
| Time mean / max (spring day, alone) | 7 / 24 ms | 22 / 62 ms | 81 / 291 ms |

- **All runs** received 288 of 288 commands.
- **TI is 5× slower:** it has the same 24 variables, but chains the network 72 times instead of 12.
- **SLSQP** did not converge in 100 iterations on 34 of 7776 TI steps (0.4 %); the best plan found was applied.
- **A longer horizon** does not change the energy at a fixed set-point, so 1 h is kept.
- **Raspberry Pi 4:** not available. The 1-h NN-MPC should fit; TI may need CasADi-generated C code.

### 4.7 Status against the plan's criteria

| Criterion | Target | Result | Status |
|---|---|---|---|
| Network accuracy (5 min) | < 0.5 °C | 0.049 °C | met |
| Energy saving | ≥ 15 % | fixed set-point +0.5 %; TI −10.1 % (schedule), −13.5 % (22 °C); standard −17.1 %, Texcoco −47.7 % | some day groups only |
| Temperature RMSE | ≤ 1.0 °C | cold side 0.03 °C; total 3.7 °C from summer without cooling | heating side |
| Step time | < 500 ms | 20 / 95 ms; TI 103 / 372 ms (PC) | met on PC |
| Monitoring | T, RH, VPD, light, soil | logged every step | met |
| Kyrgyz weather | 4 cities | 12 evaluation days 2024, 180 training days 2023 | met |

### 4.8 Limitations

- **One unheated week** is the only real data; the emulator is one-zone and its actuators are assumed. The validation (4.1) supports the conclusions, but no field test was done.
- **The forecast is ideal.** A real forecast error would reduce the TI saving.
- **No noise or delays** are modelled, which favours the high PID gain.
- **The network learns the emulator.** It has a 2.1 °C error on real days at 1 h and is weak beyond 6 h.
- **16 Sep** is both the network's validation day and an evaluation day.
- **TI limits are soft** (up to 0.15 °C under 18 °C), and the horizon causes the midnight pre-heating.
- **The TI baseline** is a fixed schedule.
- **Compute times** were measured on a PC only.

## 5. Conclusion

### 5.1 Summary of findings

All plan stages are implemented, tested and connected over MQTT:
- the emulator, calibrated and validated (2.1 °C, 2.3 °C on held-out days, robust to ±30 %);
- Kyrgyz weather;
- the network (0.049 °C at 5 min);
- the PID baselines;
- the NN-MPC with three objectives.

They were compared on 27 days.

- **At a fixed set-point** the NN-MPC cannot save energy, and neither can any controller (+0.5 %, ≤ 0.1 % possible). It controls better: −26 % cold-side error, −24 % heater movement, +5 % hours in band.
- **With temperature integration** its forecast saves 10.1 % against the best day/night PID and 13.5 % against the 22 °C PID. The saving is up to 36–48 % on sunny days and 1–3 % in cloudy winters.
- **A step takes 20 ms** (103 ms for TI), within the 500 ms budget.

The NN-MPC's value lies in deciding *when* to heat where the goal allows it, not in tracking a fixed set-point.

### 5.2 Potential improvements

1. A network that estimates the hidden floor temperature (LSTM or state observer) for 12–24-h horizons.
2. A day/night tariff or a heat pump with a temperature-dependent COP, where timing saves money even at a fixed set-point.
3. Forecast errors, sensor noise and actuator delays.
4. Humidity and VPD in the cost; cooling or shading.
5. A second model (GreenLight [13], based on [12]).
6. A rule-based TI baseline with a forecast.
7. A measurement on a Raspberry Pi 4.

## 6. References

1. devdope. *Smart Greenhouse Climate Dataset.* Kaggle. https://www.kaggle.com/datasets/devdope/smart-greenhouse-climate-dataset
2. Open-Meteo. *Historical Weather API.* https://open-meteo.com/en/docs/historical-weather-api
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
15. H. Hersbach et al. The ERA5 global reanalysis. *Quarterly Journal of the Royal Meteorological Society,* 146(730), 2020.
16. ASAE EP406. *Heating, Ventilating and Cooling Greenhouses.* American Society of Agricultural Engineers (engineering practice).
17. A. J. Both. *Greenhouse Glazing.* Michigan State University / Rutgers University extension. https://www.canr.msu.edu/floriculture/uploads/files/AJBothGreenhouseGlazing.pdf
18. University of Florida IFAS Extension. *Fan Ventilation for Greenhouses,* publication AE030. https://edis.ifas.ufl.edu/publication/AE030
19. O. Körner, H. Challa. Design for an improved temperature integration concept in greenhouse cultivation. *Computers and Electronics in Agriculture,* 39(1), 2003.
20. B. Efron, R. J. Tibshirani. *An Introduction to the Bootstrap.* Chapman & Hall, 1993.
21. University of Georgia Cooperative Extension. *Greenhouses: Heating, Ventilation and Cooling,* bulletin B792. https://fieldreport.caes.uga.edu/publications/B792/greenhouses-heating-ventilation-and-cooling/
