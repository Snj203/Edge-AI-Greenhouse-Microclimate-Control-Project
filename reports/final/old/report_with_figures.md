# Edge-AI Greenhouse Microclimate Control Using NN-MPC

**Final report**

Minbaev Sanzhar, COMSE-23<br>
Source code: <https://github.com/Snj203/Edge-AI-Greenhouse-Microclimate-Control-Project>

---

## Summary

A neural-network model predictive controller (NN-MPC) and a PID controller were compared on a self-written,
calibrated greenhouse emulator connected over MQTT, on 27 evaluation days: synthetic weather, real days of a
Mexican greenhouse and real 2024 weather of four Kyrgyz cities. The main findings:

- **At a fixed set-point no controller can save energy.** Holding 22 °C, the NN-MPC uses +0.5 % energy compared
  with the PID, but it holds the temperature better: 26 % lower cold-side error and 24 % less heater movement.
  The tuned PID already misses 22 °C by only 0.04 °C. The energy that any controller could still save at a
  fixed set-point is about 0.1 %.
- **Energy is saved when the goal allows freedom.** Under temperature integration (the daily mean must be at
  least 22 °C and the temperature must stay within 18–27 °C), the NN-MPC uses its weather forecast to let
  the sun do the heating:
  - **−10.1 % energy against a PID with a day/night schedule**, lower on 25 of 26 days, 95 % CI of the
    daily difference −33 to −18 kWh;
  - **−13.5 % against the PID holding 22 °C**.
- **The emulator is a sound test bed.** Its calibration does not over-fit: 2.32 °C error on held-out days
  against 2.16 °C on fitted days. Its parameters are physically plausible. The result keeps its sign when the
  uncertain parameters are changed by ±30 %: −13.0 to −13.5 % for temperature integration.
- **The controller runs in real time.** The NN-MPC step takes 20 ms on average (95 ms at most). The
  temperature-integration variant with its 6-hour horizon takes 103 ms on average (372 ms at most). Both stay
  under the 500 ms budget, with 0 MQTT timeouts.
- **The plan's target of ≥ 15 % energy saving is reached only on some day groups.** It is −17 % on the four
  standard days and −48 % on the real Texcoco days, both against the constant 22 °C PID. On average it is
  −10 % to −13.5 %.

## 1. Introduction

### 1.1 Problem description

A greenhouse has to be heated at night and ventilated during the day. Heating is its largest running cost,
and the indoor climate decides how well the crop grows. The real greenhouse used in this project (Texcoco,
Mexico, one week of September 2025, no climate control) shows the problem clearly: the indoor temperature is
below 20 °C 55 % of the time and above 24 °C 32 % of the time.

The usual controller is a PID. It reacts to an error that already exists:
- it starts ventilating only after the greenhouse has become too warm;
- it cannot see that the morning sun is about to heat the greenhouse up.

Model predictive control (MPC) instead uses a model of the greenhouse to plan the heater and the ventilation
over the next hours, and applies only the first step of the plan. In this project the model inside the MPC is
a neural network trained on data (NN-MPC).

**Research question:** how does NN-MPC compare to PID control in energy efficiency and climate stability?

### 1.2 Objectives

1. Build a physics-based greenhouse emulator, calibrate it to the real data and check that it is valid.
2. Train a neural network that predicts the greenhouse state 5 minutes ahead (temperature error < 0.5 °C).
3. Implement and tune a PID controller as the baseline.
4. Implement an NN-MPC controller that computes a step in less than 500 ms (the edge-device budget).
5. Compare both controllers in energy use and climate stability. The plan's targets are ≥ 15 % energy saving
   and a temperature RMSE ≤ 1 °C.
6. Connect the emulator and the controller through MQTT, as real sensors, controller and actuators would be.
7. Evaluate the controllers on real weather of Kyrgyzstan.

### 1.3 Scope

- **In scope:**
  - control of the air temperature with a heater and ventilation (0–100 % each);
  - monitoring of humidity, VPD, light and soil moisture;
  - all software runs on a PC.
- **Out of scope:**
  - CO₂, cooling or shading;
  - real hardware;
  - sensor noise and actuator delays;
  - humidity is monitored but not controlled.

### 1.4 Since the midterm

The midterm compared the controllers on 4 days. This report adds:
- real weather of Kyrgyzstan (Open-Meteo);
- 27 evaluation days with paired statistics;
- per-controller warm start;
- comfort-band and temperature-integration objectives;
- a PID with a day/night schedule;
- retraining of the network on warm-start days;
- validation of the emulator (cross-validation, plausibility, sensitivity).

The heater power was also raised from 300 to 500 W/m² (Section 2.3), and all tuning was redone afterwards.
The midterm's numbers are therefore superseded by the ones below.

## 2. Methodology

### 2.1 System model

<img src="report_figures/fig01_architecture.png" width="100%" alt="System architecture">

*Figure 1. System architecture.*

- The **real dataset** is used to calibrate the **emulator**, which plays the greenhouse.
- The emulator and the **controller** are separate MQTT clients. They talk only through the **Mosquitto
  broker**:
  - every 5 simulated minutes the emulator publishes the sensor readings on `greenhouse/sensors/data`. For
    the NN-MPC the message also carries the weather forecast for its horizon;
  - the controller answers with a command on `greenhouse/actuators/control`;
  - the start and end of a run are announced on `greenhouse/emulator/status`.
- **Lockstep mode:** the emulator waits for the reply to every step, so a run gives the same result however
  fast the controller is. A real-time mode (one step every N seconds) is used for live demonstrations.
- The **surrogate neural network** is trained on emulator days and is used inside the NN-MPC.

### 2.2 Data handling

**Texcoco greenhouse dataset** [1]:
- 1926 records of 33 signals with a 5-minute step;
- indoor air temperature and humidity, VPD, light (PPFD and lux), soil temperature and moisture;
- hourly outdoor weather (temperature, humidity, solar radiation, wind).

It was processed as follows:

| Finding | Processing |
|---|---|
| The first 137 records were made before the sensors were in the greenhouse (flat 32 °C, no light in full sun, soil moisture 0 %) | removed; 1789 records remain (6 full days, 12–17 Sep) |
| Soil-moisture faults (< 10 %) and saturation spikes (≥ 99 %) after irrigation | flagged as invalid |
| 9 irrigation events (a rise > 15 % between two records), always 09:00–16:00 | detected; reproduced by the emulator's irrigation rule |
| VPD equals the Tetens formula [14] of temperature and humidity; lux = 54.05 × PPFD | treated as derived signals, computed the same way in the emulator |
| Outdoor weather is hourly | linearly interpolated to the 5-minute grid; solar radiation shifted −30 min, because it is the mean of the preceding hour |

<img src="report_figures/fig02_data.png" width="85%" alt="Indoor sensors over the week">

*Figure 2. Indoor sensors over the week. Grey: excluded setup period. Red points: soil-sensor saturation spikes.*

**Weather of Kyrgyzstan** (new). Hourly historical weather comes from the Open-Meteo archive API [2], which is
based on the ERA5 reanalysis [15].
- **Download:** `scripts/fetch_weather.py`, no API key, timezone Asia/Bishkek. The 24 monthly files are
  stored in the repository, so the experiments run without a network connection.
- **Cities:** Bishkek, Osh, Naryn (2040 m, the coldest) and Cholpon-Ata (Issyk-Kul).
- **Months:** January, April and July.
- **Years:** 2023 is used for training and tuning, 2024 for evaluation, so no evaluation day is ever seen
  in training.
- **Variables:** air temperature, relative humidity, shortwave radiation, 10 m wind, and soil temperature
  at 28–100 cm and 100–255 cm.
- **Processing:**
  - the hourly values are interpolated to 5 minutes exactly like the Texcoco weather;
  - gaps are interpolated;
  - the deep-ground temperature of the emulator is the daily mean of the 100–255 cm soil temperature.
- **Evaluation days:** for each city and month of 2024, the day whose mean temperature is closest to the
  month's median (12 days).

| Evaluation day | Outdoor mean / min, °C | | Evaluation day | Outdoor mean / min, °C |
|---|---|---|---|---|
| Bishkek 1 Jan | 0.8 / −4.2 | | Naryn 9 Jan | −4.2 / −10.3 |
| Bishkek 8 Apr | 12.6 / 6.1 | | Naryn 27 Apr | 7.2 / 2.9 |
| Bishkek 7 Jul | 23.9 / 18.8 | | Naryn 16 Jul | 17.6 / 10.5 |
| Osh 4 Jan | 3.4 / −1.8 | | Cholpon-Ata 3 Jan | −0.3 / −1.5 |
| Osh 18 Apr | 14.0 / 6.0 | | Cholpon-Ata 11 Apr | 7.9 / 5.9 |
| Osh 20 Jul | 25.4 / 17.8 | | Cholpon-Ata 13 Jul | 17.5 / 14.1 |

### 2.3 Greenhouse emulator

The emulator is a lumped energy and water balance model per m² of floor. It has five states:
- air temperature T;
- water vapour density C;
- floor temperature T_f (a heat store, not measured);
- soil temperature T_s;
- soil moisture SM.

Its inputs are the heater u_h and the ventilation u_v (0–1) and the outdoor weather.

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

- I is the outdoor solar radiation.
- The equations are integrated with the fourth-order Runge–Kutta method, using 60 s sub-steps inside each
  5-minute step.
- Energy is counted in kWh for a 100 m² greenhouse.

**Calibration.**
- The emulator is driven by the real outdoor weather with the heater and vents off, as in the real
  greenhouse.
- Its parameters are fitted by bounded least squares (SciPy `least_squares` [8]):
  - 15 thermal and humidity parameters on air temperature, humidity and soil temperature;
  - then 4 soil-water parameters on soil moisture.
- The light transmission τ is a linear fit.

**Actuators (assumed, not identifiable from free-floating data).** These values could not be calibrated,
because the real greenhouse was never heated or ventilated:
- maximum ventilation vent_max = 30 air changes per hour;
- fan power 10 W/m²;
- heater power P = 500 W/m².

The heater was raised from 300 W/m² at the midterm because 300 W/m² could not hold 22 °C on any Kyrgyz
January night. On the coldest evaluation day (Naryn, 9 January 2024) both the PID and the NN-MPC would have
the heater at 100 % for 18.5 hours and the air would fall to 13.6 °C (`scripts/winter_capacity.py`). The
required power follows from the fitted cover: (9.22 + 0.46) W/(m²·K) × (22 − (−26.6)) K ≈ 470 W/m² for the
coldest hour of the training weather (Bishkek, January 2023).

**Validation** (new; no second emulator was used):
1. **Leave-one-day-out cross-validation.** For each of the 6 days, the 15 thermal and humidity parameters
   are refitted with that day left out of the error, and the emulator is scored on that day only.
2. **Plausibility** of the fitted and assumed values against engineering references [16]–[18].
3. **Sensitivity of the conclusions.** The four least certain parameters are changed by ±30 % in the
   emulator only, one at a time: heater power, maximum ventilation, floor heat capacity and cover heat loss.
   - The controllers, the network and the tuned weights stay as they are. For the NN-MPC this is also a test
     of model mismatch.
   - The two main comparisons are repeated on 4 days.

**Weather profiles** for the experiments:
- real Texcoco days;
- real Kyrgyz days;
- three synthetic profiles (summer, winter, spring), built from a daily temperature cycle, a solar arc and
  slowly varying random clouds, temperature and wind, reproducible by a random seed.

### 2.4 Surrogate neural network

- **Task:** predict the state 5 minutes ahead (12 inputs, 6 outputs) from:
  - the current state: temperature, humidity, VPD, lux, soil moisture, soil temperature;
  - the actuators: heater, ventilation;
  - the weather: solar radiation, outdoor temperature, humidity, wind.
- **Architecture:** a multilayer perceptron 12 → 64 → 32 → 6 with ReLU (3110 parameters).
  - Inputs are standardised. The network predicts the standardised *change* of the state.
  - Outputs are kept within physical limits.
  - A prediction over a horizon is obtained by chaining the network (rollout).
- **Training data:** 450 emulator days plus the real days. The real data never show the effect of the heater
  or the vents.
  - **Weather:** synthetic profiles with random perturbations (210 days), Texcoco weather of 12, 13 and
    15 Sep (60 days), and random days of Kyrgyzstan 2023 (180 days: 4 cities × 3 months × 15). Without the
    Kyrgyz days, winter weather below 0 °C would be outside the training data.
  - **Control styles:** random levels held 15 min – 3 h, a noisy thermostat with a random set-point, blocks
    of fixed levels, and off.
  - **Warm start (new):** 70 % of the emulator days start from a heated greenhouse. Before the day, a
    thermostat holds a random 18–24 °C for 5 days.
    - The floor heat store is not an input of the network.
    - A network trained only on cold starts under-predicted the temperature of the heated greenhouse by
      0.5–1 °C in closed loop (Section 4.2).
  - **Split:**
    - emulator days are split by whole days: 313 train, 67 validation, 70 test;
    - real days are split explicitly: validation 16 Sep, test 14 and 17 Sep;
    - the weather of the controller evaluation days (14, 16, 17 Sep and Kyrgyz 2024) is never used for
      emulator training days.
- **Training:** MSE loss on the standardised change, Adam [10] (learning rate 0.001, batch 64), early stopping
  on the validation loss; PyTorch [9].
- **Variants:** the plan's 9 inputs and the extended 12 inputs. The extended variant has the lower 1-hour
  error on the validation days and is selected.

### 2.5 PID controller

A discrete PID [4] runs once per sensor message, every 5 minutes, with gains in minutes:

```
e = T_set − T,   u = Kp·e + Ki·Σe·Δt + Kd·Δe/Δt,   u limited to 0–100 %
```

- **Anti-windup:** the integral is limited to ±100 % and is frozen while the output is saturated and the error
  pushes it further.
- **Heater + vent loop:** a second PID opens the vents above a vent set-point. While the heater is on, the
  vents stay closed and the vent loop is reset (interlock).
- **Variants:**
  - **constant set-point:** 22 °C, vents above 23 °C;
  - **comfort band:** heating to 21 °C (or 21.5 °C), vents above 23 °C;
  - **day/night schedule for temperature integration:** heating to S_night without sun and to S_day with sun
    (solar radiation > 20 W/m²), vents above 26.5 °C.
- **Tuning:** grid search on 12 tuning days, none used for evaluation: 3 synthetic profiles × 3 random weather
  variants, plus 3 Kyrgyz days of 2023.
  - **Gains:** the lowest mean temperature RMSE among gains whose actuators move at most 1 % per step on
    average.
  - **Schedule (S_night, S_day):** grid of 18–22 °C × 22–25.5 °C in 0.5 °C steps. The choice is the least
    energy for which the daily mean is ≥ 22 °C and the minimum ≥ 18 °C on every tuning day.

### 2.6 NN-MPC controller

Every 5 minutes the controller finds the heater and vent plan over a horizon of N steps that minimises

```
J = Σ_k [ α·E(u_k) + β·D(T_k) ] + γ·Σ_blocks |u_b − u_{b−1}|²  (+ the TI term below)
```

- T_k is predicted by chaining the surrogate network over the plan.
- E(u_k) is the heater and fan energy of step k in kWh.
- Only the first step is applied (receding horizon [3]).

The deviation cost D depends on the objective:

| Objective | D(T) | Horizon | Use |
|---|---|---|---|
| `track` (the plan's) | (T − 22)² | 1 h, 12 single steps | hold 22 °C |
| `band` | (distance outside 21–23 °C)² | 1 h | stay in the comfort band with least energy |
| `ti` (temperature integration) | (distance outside 18–27 °C)², β = 100 | 6 h, 12 blocks of 30 min | daily mean ≥ 22 °C |

- **Temperature integration (TI)** [19]. Plants respond to the average temperature over a day more than to
  the temperature at each moment, so the daily mean can be held while the instantaneous temperature floats
  within wider limits.
  - **Mean term:** the TI objective adds λ·max(0, 22 − T̄_day)² with λ = 2000.
  - **T̄_day** is the mean of today's temperatures: those measured since midnight plus those predicted within
    the horizon that are still today. The rest of the day is assumed to be at 22 °C, so any shortfall must be
    made up within the horizon.
  - **Same requirement for both controllers:** the PID schedule is tuned to the same rule (daily mean ≥ 22 °C,
    18–27 °C).
- **Weights:**
  - α = 1 per kWh, β = 10 per °C² (the plan's values);
  - γ penalises changes of the actuators and is tuned with the same rule and days as the PID.
- **Control blocking (TI only):** each actuator level is held for 30 minutes. The 6-hour plan therefore has
  12 × 2 = 24 decision variables, the same number as the 1-hour plan.
- **Optimiser:** SciPy SLSQP [7], [8] with bounds 0–100 %. The exact gradient dJ/du comes from the network
  rebuilt in CasADi [6] from the PyTorch weights.
- **Weather forecast:** the weather of the next N steps travels in the sensor message. This is an ideal
  forecast.
- **Offset-free correction** [5]:
  - the controller compares each new reading with its own one-step prediction;
  - it adds 30 % of the difference to a temperature bias d, limited to ±0.5 °C per step;
  - d is added to the predicted steps (in TI, to the first hour; afterwards the offset is kept).
- **Interlock:** as with the PID, the vents stay closed while the heater is on.

### 2.7 Experiment design and metrics

- **Evaluation days (27):**
  - **standard (4):** the real Texcoco day 14 Sep and the three synthetic profiles with seed 0, i.e. the
    midterm's days;
  - **synthetic (9):** the three profiles with seeds 1–3;
  - **texcoco (2):** the real days 16 and 17 Sep;
  - **kyrgyz (12):** the 2024 days above.
- **Warm start per controller:**
  - before every 24-hour run, the day's weather is replayed for 7 days while a reference thermostat holds
    that controller's own heating set-point;
  - in the midterm every controller started from 22 °C, which gave a 21 °C controller the floor's stored heat
    for free;
  - the TI controllers start from 22 °C, their mean.
- **Forecast beyond the day:** the weather is built for 24 + 12 hours. Every controller runs the same 24 hours,
  and the 6-hour horizon still has a forecast at the end of the day.
- **Pairs with the same goal:**
  - hold 22 °C: `pid_heat_vent` vs `nn_mpc`;
  - band 21–23 °C: `pid_band` vs `nn_mpc_band`;
  - band 21.5–23 °C;
  - temperature integration: `pid_ti` vs `nn_mpc_ti`.
- **For reference:**
  - "plan-style": PID at 22 °C against NN-MPC in the band. This is unequal comfort;
  - TI against the constant 22 °C PID.
- **Metrics:**
  - energy: heater, fans, total kWh;
  - temperature RMSE from 22 °C, split into the cold side (below 22) and the warm side (above);
  - hours in 21–23 °C, with a 0.05 °C tolerance;
  - degree-hours below and above the band and the target;
  - actuator movement Σ|Δu|;
  - TI: daily-mean shortfall, minimum temperature, hours outside 18–27 °C;
  - hours with the heater at its limit;
  - compute time per step.
- **Statistics:**
  - totals over the days;
  - per-day differences with a bootstrap 95 % confidence interval of the mean (5000 resamples of the days)
    [20];
  - days won and lost.
  - A day on which either controller has the heater at ≥ 99 % for more than an hour is left out of the
    energy statistics. That day is beyond the heater's capacity, so it says nothing about the controller.
- **Real time:** the 4 standard days of the six main controllers run over MQTT one at a time on an idle
  machine; all other runs are direct calls in parallel processes.

## 3. Implementation / Simulation

### 3.1 Environment

| Component | Use |
|---|---|
| Python 3.14, virtual environment, fixed package versions | all code |
| NumPy 2.5, pandas 3.0, SciPy 1.18 [8] | data handling, calibration, SLSQP optimiser |
| PyTorch 2.14 [9] | surrogate network: training, saving, rollout |
| CasADi 3.8 [6] | the network rebuilt for fast exact gradients |
| Eclipse Mosquitto [11], paho-mqtt 2.1 | MQTT broker and client |
| Open-Meteo archive API [2] (urllib) | historical weather of Kyrgyzstan |
| Matplotlib | figures |
| pytest | 61 automated tests |

### 3.2 Project structure

```
configs/default.yaml     all settings, fitted parameters, tuned gains, evaluation days
dataset/                 the Texcoco CSV
data/weather/kg/         Open-Meteo weather of 4 Kyrgyz cities (24 monthly CSV files)
src/utils/               configuration, dataset loading, MQTT client, metrics, plots
src/emulator/            emulator model, weather profiles (synthetic, Texcoco, Kyrgyz), emulator MQTT node
src/models/              training data, network, training and evaluation, CasADi version
src/controllers/         PID, NN-MPC, controller MQTT node, experiment runner
scripts/                 one script per task (see 3.5)
tests/                   automated tests
models/, results/        trained networks, tables and figures (earlier versions kept in old*/ folders)
```

### 3.3 Stages

| Stage | Implemented | Main scripts |
|---|---|---|
| 1. Environment, data, emulator | data analysis, emulator, calibration, weather profiles, emulator over MQTT | `check_env.py`, `eda_dataset.py`, `calibrate_emulator.py`, `run_emulator.py` |
| 2. Surrogate network | training data, two network variants, training, evaluation, actuator check | `prepare_training_data.py`, `train_surrogate.py` |
| 3. PID and experiment setup | PID variants, grid-search tuning, warm start, offline and MQTT runs, metrics | `tune_pid.py`, `run_controller.py` |
| 4. NN-MPC | NN-MPC, CasADi network, γ tuning, runs over MQTT, compute time | `tune_mpc.py`, `run_nn_mpc.py` |
| 5. Real weather (final) | Open-Meteo download, Kyrgyz weather profiles, retraining with Kyrgyz and warm-start days | `fetch_weather.py`, `prepare_training_data.py` |
| 6. Full comparison (final) | 27 days, per-controller warm start, band and TI objectives, PID schedule, statistics, horizon study | `tune_pid_ti.py`, `run_comparison.py` |
| 7. Emulator validation (final) | leave-one-day-out calibration, ±30 % sensitivity, closed-loop rollout check | `calibrate_emulator.py --cv`, `sensitivity.py`, `surrogate_rollout.py` |
| 8. Results (final) | all figures of this report | `plot_results.py` |

### 3.4 Code snippets

**Real weather: download one city and month from Open-Meteo** (`scripts/fetch_weather.py`):

```python
query = urllib.parse.urlencode({
    "latitude": city_cfg["lat"], "longitude": city_cfg["lon"],
    "start_date": start.strftime("%Y-%m-%d"), "end_date": end.strftime("%Y-%m-%d"),
    "hourly": ",".join(VARIABLES), "timezone": timezone,
})
with urllib.request.urlopen(f"{ARCHIVE_URL}?{query}", timeout=60) as resp:
    return parse_response(json.load(resp))
```

**Representative evaluation day: the mean temperature closest to the month's median** (same file):

```python
day = hourly["time"].dt.floor("D")
counts = hourly.groupby(day)["outdoor_temp"].count()
means = hourly.groupby(day)["outdoor_temp"].mean()
full = counts[counts == 24].index[:-1]  # the last day has no 24:00 value to interpolate to
means = means.loc[full]
return (means - means.median()).abs().idxmin()
```

**Kyrgyz weather profile for the emulator** (`src/emulator/weather.py`):

```python
city, start = parse_kg_profile(profile)          # "kg:bishkek:2024-01-01"
times = pd.date_range(start, start + pd.Timedelta(hours=hours), freq=f"{dt}min", inclusive="left")
hourly = load_kg_hourly(cfg, city, start, times[-1] + pd.Timedelta(hours=1))
df = interpolate_hourly(hourly["time"], hourly, times)   # same 5-min interpolation as Texcoco
in_run = (hourly["time"] >= start) & (hourly["time"] <= times[-1])
ground = float(hourly.loc[in_run, cfg["kyrgyz_weather"]["deep_soil_column"]].mean())
df.attrs = {"profile": profile, "ground_temp": ground, "initial_state": None}
```

**Training data: warm-start episodes** (`src/models/data.py`):

```python
is_warm = bool(rng.random() < warm.get("share", 0.0))
if is_warm:   # charge the floor heat store as in the controller runs
    t_set = float(rng.uniform(*warm["target_range"]))
    spin = hold_target_policy(t_set, vent_above=t_set + float(rng.uniform(1.0, 3.0)))
    emu = create_emulator(weather, ep_cfg, spin_up_days=int(warm["days"]), spin_up_policy=spin)
else:
    emu = create_emulator(weather, ep_cfg, spin_up_days=1)
log = run(emu, weather, policy)
```

**NN-MPC: cost function in CasADi with control blocks and the TI term** (`src/controllers/controller_nn_mpc.py`):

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

**NN-MPC: one control step** (same file):

```python
past_sum, mask, n_req = self._ti_window(obs, float(s0[0]))   # TI bookkeeping of today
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

**Experiment: one run, warm-started at the controller's own set-point** (`src/controllers/experiment.py`):

```python
spec = controller_specs(cfg)[name]
ctrl = make_controller(cfg, name, **overrides)
if job.get("physics"):        # sensitivity study: change the plant only, the controller does not know
    cfg = copy.deepcopy(cfg)
    cfg["emulator"]["physics"].update(job["physics"])
weather, emu, forecast = prepare_day(cfg, day, warm_target=spec["warm"])
log = (run_mqtt(ctrl, emu, weather, cfg, forecast_weather=forecast) if job.get("mqtt")
       else run_offline(ctrl, emu, weather, forecast))
```

**Statistics: bootstrap confidence interval of the mean daily difference** (`scripts/run_comparison.py`):

```python
def bootstrap_ci(x, n=5000, seed=0):
    rng = np.random.default_rng(seed)
    means = rng.choice(x, size=(n, len(x)), replace=True).mean(axis=1)
    return float(np.percentile(means, 2.5)), float(np.percentile(means, 97.5))
```

**Real-time loop: the controller answers each sensor message over MQTT** (`src/controllers/mqtt_node.py`):

```python
def _on_sensors(self, obs):
    heater, vent = self.controller(obs)
    step = obs.get("step")
    self.bridge.publish_actuators({"heater_power": heater, "ventilation_rate": vent, "step": step})
```

### 3.5 How to run

```powershell
pip install -r requirements.txt
python scripts/check_env.py                  # packages, PyTorch, dataset, MQTT broker
python -m pytest                             # 61 tests
python scripts/fetch_weather.py              # Kyrgyz weather (files are already in data/weather/kg)
python scripts/calibrate_emulator.py --cv    # calibration and its leave-one-day-out check
python scripts/prepare_training_data.py      # training data (450 emulator days + real days)
python scripts/train_surrogate.py            # network training and evaluation
python scripts/surrogate_rollout.py          # network error over 1-12 h in closed loop
python scripts/tune_pid.py                   # PID gains
python scripts/tune_pid_ti.py                # PID day/night schedule for temperature integration
python scripts/tune_mpc.py                   # NN-MPC gamma (and --objective band)
python scripts/run_comparison.py             # 27 days x all controllers, MQTT, statistics (~20 min)
python scripts/sensitivity.py                # emulator parameters +-30 % (~8 min)
python scripts/winter_capacity.py            # coldest day with the 300 W/m² heater (~1 min)
python scripts/plot_results.py               # figures -> results/final/

# live demo in two terminals
python scripts/run_controller.py --controller nn_mpc
python scripts/run_emulator.py --warm --forecast 12 --interval 0.2
```

### 3.6 Verification

- **61 automated tests**, including:
  - data flags;
  - emulator physics (heating warms; ventilation cools, but not below the outdoor temperature; energy
    accounting);
  - parsing of the Open-Meteo files and the Kyrgyz weather profile;
  - the network (shapes, saving and loading, gradients, physical limits);
  - the PID formula, anti-windup and schedule;
  - metrics on a hand-made log;
  - the CasADi network equal to PyTorch;
  - the gradient of every NN-MPC objective equal to finite differences;
  - the TI bookkeeping across midnight;
  - the warm start at the controller's set-point;
  - the evaluation days never being tuning days;
  - the sensitivity study changing only the plant.
- **MQTT equals direct calls:** a run over MQTT in lockstep gives exactly the same commands and climate as
  calling the controller directly.
- **Final MQTT runs:** all 24 received 288 of 288 commands with 0 timeouts.

## 4. Results and Discussion

### 4.1 Is the emulator valid?

**Calibration on the whole week** (1789 points, heater and vents off):

| Variable | RMSE | R² |
|---|---|---|
| Air temperature | 2.14 °C | 0.90 |
| Air humidity | 4.97 %RH | 0.90 |
| VPD | 0.42 kPa | 0.84 |
| Soil temperature | 0.36 °C | 0.94 |
| Soil moisture | 2.74 % | 0.70 |
| Light (PPFD) | 46 µmol/m²/s | 0.67 |

<img src="report_figures/fig03_calibration.png" width="68%" alt="Calibration">

*Figure 3. Measured (grey) and emulated (red) climate over the real week, heater and vents off.*

**Cross-validation.**
- On a day left out of the fit, the temperature error is 2.32 °C, against 2.16 °C on days used in the fit
  (Figure 4). The fit does not over-fit particular days.
- The fitted parameters move by at most ±20 % between the folds, except:
  - the leakage, 0.91–1.39× the full-week value;
  - the floor heat capacity, 0.41–1.21×. The floor temperature is not measured, so its heat capacity is only
    weakly identified.
- The remaining ≈ 2 °C error is the limit of a one-zone model driven by hourly weather. It is largest in short
  peaks on sunny afternoons. Both controllers are compared on the same emulator, so this error favours
  neither of them.

<img src="report_figures/fig04_calibration_cv.png" width="70%" alt="Calibration cross-validation">

*Figure 4. Air-temperature RMSE per day, fitted with the day (light) and without it (dark).*

**Plausibility** of the parameters:

| Parameter | Value | Typical value / check | Verdict |
|---|---|---|---|
| Cover heat loss (fit) | 9.22 W/(m²·K) of floor | single film or glass ≈ 6.2 W/(m²·K) of **cover** [16], [17]; × cover/floor ratio 1.2–1.5 → 7.4–9.3 | plausible for a single-layer cover |
| Leakage (fit) | 0.46 1/h closed, ≈ 1.2 1/h at 10 km/h wind | new houses 0.5–1 1/h, old glass houses 1–4 1/h [21] | plausible |
| Air-node heat capacity (fit) | 128 kJ/(m²·K) | air alone 3 m × 1.2 kg/m³ × 1005 J/(kg·K) = 3.6 kJ/(m²·K) | lumped: plants, structure, top soil (≈ 35× air), stable across folds |
| Floor heat store (fit) | 2.48 MJ/(m²·K) | ≈ 1 m of moist soil; the daily temperature wave reaches only ≈ 0.1–0.15 m | high and weakly identified → sensitivity study |
| Solar gain (fit) | 44 % of outdoor radiation | cover transmission 60–80 %, part goes to the floor and to evaporation | plausible |
| Maximum ventilation (assumed) | 30 air changes/h | design rate ≈ 60/h (one volume per minute) [18] | conservative: summer overheating is partly a property of this house |
| Heater (assumed) | 500 W/m² | U·ΔT ≈ 470 W/m² at −26.6 °C (coldest training hour) | consistent with the cover |
| Light (fit) | PPFD = 0.22 × radiation | unshaded ≈ 1.2–1.7 | the Texcoco house or its sensor is shaded; affects only the light output |

**Sensitivity.** Each of the four least certain parameters was changed by ±30 % in the emulator only, on
4 days (synthetic winter and spring, Texcoco 14 Sep, Bishkek 8 Apr):

| Emulator change | Hold 22 °C: NN-MPC vs PID energy | Temperature integration: NN-MPC vs PID schedule |
|---|---|---|
| nominal | +0.39 % | −13.2 % (4 of 4 days lower) |
| heater power ×0.7 / ×1.3 | +0.38 % / +0.42 % | −13.3 %* / −13.0 % |
| maximum ventilation ×0.7 / ×1.3 | +0.37 % / +0.46 % | −13.2 % / −13.5 % |
| floor heat capacity ×0.7 / ×1.3 | +0.38 % / +0.39 % | −13.2 % / −13.4 % |
| cover heat loss ×0.7 / ×1.3 | +0.57 % / +0.24 % | −13.1 % / −13.2 % |

\* With a 30 % weaker heater, the PID schedule's morning jump from 20.5 to 24.5 °C keeps the heater at 100 %
for 1.1–1.25 h on 2 days. The value shown is over all 4 days; with the saturation rule (2 days left out) it is
−26 %.

<img src="report_figures/fig05_sensitivity.png" width="100%" alt="Sensitivity">

*Figure 5. Energy of NN-MPC relative to PID with each emulator parameter changed by ±30 %.*

- **The signs of both conclusions do not depend on the uncertain parameters.** At a fixed set-point the
  difference stays near zero. Under temperature integration the saving stays at 13 %.
- **The NN-MPC tolerates a 30 % mismatch** between its network and the plant: the daily mean stays within
  0.02 °C of 22 °C.
- The cover heat loss changes the absolute energy by ±21 % but not the comparison.

### 4.2 Surrogate network

| Temperature, test days | 5 min | 1 h (chained) | "No change", 1 h |
|---|---|---|---|
| Emulator days | 0.049 °C | 0.51 °C | 2.19 °C |
| Emulator days, Kyrgyz weather | | 0.60 °C | |
| Real days (14, 17 Sep) | 0.42 °C | 2.13 °C | 3.05 °C |

- **The plan's criterion is met:** 0.049 °C error 5 minutes ahead, against a limit of 0.5 °C.
- **The 1-hour error is higher than at the midterm** (0.51 vs 0.27 °C). The test set is harder: 70 % are
  heated greenhouses, Kyrgyz winters below −20 °C, and a 500 W/m² heater.
- **The extended 12 inputs** are better than the plan's 9 (0.51 vs 0.57 °C), most of all for humidity (1.2 vs
  3.4 %RH after 1 hour).
- **Actuator check** (4 situations × 4 actions held for 1 hour; Figure 7):
  - in all 12 cases with an actuator on, the network moves the temperature in the same direction and by about
    the same amount as the emulator;
  - with everything off the changes are small, and in two cases (winter night, summer afternoon) the network
    predicts a slight rise where the emulator gives a slight fall;
  - the largest error after 1 hour is 0.70 °C.
- **Speed:** a chained 1-hour prediction takes about 2 ms.

**Closed-loop check (new).** The test days above are mostly free-running. Inside the MPC, however, the network
predicts a *heated, controlled* greenhouse. The network was therefore started from the true state of the
closed-loop PID runs and driven with the actions and weather actually applied: 324 starts on the 27 evaluation
days.

| RMSE of the predicted temperature | 1 h | 3 h | 6 h | 12 h |
|---|---|---|---|---|
| At the end of the horizon, cold-start training (earlier) | 0.97 °C | 1.48 °C | 1.41 °C | 1.60 °C |
| At the end of the horizon, **warm-start training (current)** | **0.42 °C** | **0.73 °C** | **0.96 °C** | 2.25 °C |
| Mean over the horizon, cold-start training | 0.59 °C | 1.06 °C | 1.22 °C | 1.05 °C |
| Mean over the horizon, **warm-start training** | **0.23 °C** | **0.48 °C** | **0.61 °C** | 0.94 °C |

<img src="report_figures/fig06_surrogate_rollout.png" width="90%" alt="Network error vs horizon">

*Figure 6. Network rollouts on closed-loop data: error against the horizon for the two trainings.*

- **The first network under-predicted the heated greenhouse** by 0.5–1 °C (bias −0.84 °C after 1 hour). It had
  seen almost only greenhouses that start cold. The floor heat store is hidden from the network, so a warm
  floor looks like an unexplained heat source.
- **Retraining with 70 % warm-start days** halves the error up to 6 hours and removes most of the bias (−0.24 °C
  after 1 hour).
- **After 6 hours the error grows quickly** (2.25 °C at 12 h, bias +1.5 °C). A 12-hour TI horizon was tried
  and rejected for this reason; the TI controller uses 6 hours.

<img src="report_figures/fig07_actuator_check.png" width="100%" alt="Actuator check">

*Figure 7. Actuator check: emulator (solid) and network (dashed) for four constant actions held for 1 hour.*

### 4.3 Controller tuning

<img src="report_figures/fig08_pid_tuning.png" width="100%" alt="PID tuning">

*Figure 8. PID tuning: heater-loop RMSE over Kp × Ki (left) and a winter tuning day (right).*

**PID gains.**
- Heater loop: Kp = 120 %/°C, Ki = 4 %/(°C·min), Kd = 0.
- Vent loop: Kp = 100 %/°C, Ki = 4 %/(°C·min).
- The plan's gains (2 / 0.1 / 0.5) are far too weak. An error of 1 °C asks for only 2 % heating, while a
  winter night needs 50–80 %; on the winter tuning day the temperature fell below 17.5 °C.
- The optimum is flat, and the derivative term does not help, so the tuned controller is a PI.
- On the winter tuning day the heater loop holds 22 °C with 0.06 °C RMSE.

**γ of the NN-MPC.**

| γ | 0 | 1 | 3 | 10 | **30** | 100 | 300 |
|---|---|---|---|---|---|---|---|
| Movement of the busier actuator (%/step) | 2.85 | 1.67 | 1.35 | 1.20 | **0.85** | 0.75 | 0.70 |
| Energy (kWh/day, 12 tuning days) | 308.5 | 308.7 | 310.2 | 310.6 | **311.0** | 313.0 | 316.2 |

- γ = 30 is the smallest value within the 1 % rule, for both the tracking and the band objective.
- Smoothing costs 0.8 % energy.

**PID schedule for temperature integration.**
- Out of 72 grid points, night 20.5 °C / day 24.5 °C is the cheapest that meets the TI requirement on all
  12 tuning days: 298.1 kWh/day.
- A constant 22 °C uses 302.7 kWh/day. The best fixed schedule thus saves only 1.5 %, because it cannot know
  when the sun will come.

### 4.4 Holding a fixed set-point: no energy to save

<img src="report_figures/fig09_energy_overview.png" width="85%" alt="Energy overview">

*Figure 9. Total energy of each pair of controllers over the same 26 days (the one heater-saturated day left out).*

Results over all 27 days:

| Metric (27 days) | PID 22 °C | NN-MPC 22 °C | Difference | 95 % CI of daily difference |
|---|---|---|---|---|
| Energy | 7725 kWh | 7761 kWh | **+0.47 %** (NN-MPC lower on 6 of 27 days) | +0.9 … +1.9 kWh |
| Cold-side RMSE (below 22 °C) | 0.040 °C | 0.029 °C | **−26 %** | −0.011 … −0.002 °C |
| Degree-hours above 22 °C | 1060 | 1001 | −5.6 % | −2.9 … −1.5 |
| Hours in 21–23 °C (of 648) | 470.0 | 493.9 | **+5.1 %** | +0.6 … +1.2 h |
| Heater movement Σ\|Δu\| | 4372 % | 3337 % | **−24 %** | |
| Vent movement Σ\|Δu\| | 3720 % | 5937 % | +60 % | |
| Total RMSE from 22 °C | 3.73 °C | 3.71 °C | −0.4 % | |

| Same goal, other bands (27 days) | PID | NN-MPC | Energy | Other differences |
|---|---|---|---|---|
| Band 21–23 °C | 6950 kWh | 6984 kWh | +0.49 % | degree-hours below 21 °C −29 %, hours in band +8.7 %, heater movement −23 % |
| Band 21.5–23 °C | 7330 kWh | 7357 kWh | +0.37 % | hours in band +4.1 %, heater movement −24 % |

<img src="report_figures/fig10_day_hold_winter.png" width="72%" alt="Holding 22 degrees on a winter day">

*Figure 10. Winter day, both controllers holding 22 °C: the same temperature, heater power and energy
(503.4 vs 503.7 kWh).*

**Why there is nothing to save.**
- To keep the air at 22 °C, the heater must replace the losses UA·(22 − T_out) minus the solar gain, every
  hour. These losses depend on the temperature that is held, not on the controller that holds it.
- A controller can only change the energy by holding a *different* temperature.
- The tuned PID is below 22 °C by only 7.5 °C·h over 27 days. At UA ≈ 0.97 kW/K (100 m²) that is ≈ 7 kWh,
  or 0.1 % of 7725 kWh. This is the most that any controller could save at this set-point.
- The NN-MPC holds the set-point even more tightly. This is why it uses slightly more energy: of the extra
  ≈ 36 kWh, ≈ 19 kWh are heating and ≈ 16 kWh fans. It starts ventilating earlier, because it sees the coming
  sun, and its vents move 60 % more.
- On the synthetic summer days it uses 6–8 % more, a small absolute amount: 117 vs 109 kWh over 4 days. There
  the vent fans are most of the energy (69 of 117 kWh).

**Where the NN-MPC is better:** a smoother heater (−24 %), a lower cold-side error, more hours in the
comfort band and less overheating.

<img src="report_figures/fig11_energy_comfort.png" width="72%" alt="Energy vs comfort">

*Figure 11. Energy against degree-hours below 22 °C. PID with set-points of 22 / 21.5 / 21 °C, NN-MPC tracking
22 / 21.5 / 21 °C and NN-MPC in the band.*

**Energy against comfort** (Figure 11): every 0.5 °C lower set-point saves ≈ 5 % energy. The PID line lies at
or slightly below the NN-MPC lines. Lowering the set-point (or accepting a wider band) is what saves energy at a
fixed goal, not the controller type.

**The plan's comparison is misleading.** NN-MPC in the 21–23 °C band against PID at 22 °C gives −9.6 % (27 of
27 days). That saving comes from the lower comfort:
- the mean temperature is 22.9 instead of 23.6 °C;
- there are 413 instead of 7.5 °C·h below 22 °C;
- a PID with the same band uses 0.5 % *less* than the NN-MPC.

This number is reported for reference only.

### 4.5 Temperature integration: the NN-MPC saves 10–13.5 %

The NN-MPC (6-hour horizon, forecast) is compared with the best fixed day/night PID schedule (20.5 / 24.5 °C).
Both must keep the daily mean ≥ 22 °C and the temperature within 18–27 °C. The constant 22 °C PID is shown for
reference. Naryn on 9 Jan is left out of the energy totals: both TI controllers had the heater at 100 % for
1.5 and 4 hours.

| 26 days (27 for comfort) | PID schedule | **NN-MPC TI** | PID 22 °C |
|---|---|---|---|
| Energy | 6627 kWh | **5959 kWh** | 6892 kWh |
| NN-MPC TI against this controller | **−10.1 %**, lower on 25 of 26 days, CI −33.2 … −18.4 kWh/day | | **−13.5 %**, lower on 26 of 26, CI −46.7 … −25.1 kWh/day |
| Largest daily-mean shortfall below 22 °C | 0.126 °C (3 days > 0.05) | **0.018 °C** | 0.017 °C |
| Minimum temperature | 19.76 °C | 17.85 °C | 21.23 °C |
| Degree-hours below 18 °C | 0 | 0.44 (13 days, ≤ 0.15 °C below) | 0 |
| Degree-hours above 23 °C | 1265 | **1096 (−13 %)** | 843 |
| Heater movement Σ\|Δu\| | 11 425 % | **4362 % (−62 %)** | 4372 % |

| Day group | Days | vs PID schedule | vs PID 22 °C |
|---|---|---|---|
| Standard (midterm days) | 4 | −11.5 % | **−17.1 %** |
| Synthetic | 9 | −9.0 % | −11.8 % |
| Real Texcoco | 2 | **−35.8 %** | **−47.7 %** |
| Kyrgyzstan 2024 | 11 | −8.4 % (10 of 11 days) | −10.6 % (11 of 11) |

<img src="report_figures/fig12_ti_day_texcoco.png" width="72%" alt="Temperature integration, Texcoco">

*Figure 12. Temperature integration on a real sunny day (Texcoco, 14 Sep): sun, temperature, heater and energy so
far.*

**Where the saving comes from** (Figures 12 and 13):

1. **The sun is free heat, and the NN-MPC knows when it will come.**
   - It lets the night cool to the 18 °C limit before sunrise, because the forecast shows that the sun will
     lift the daily mean.
   - The PID schedule switches to its day set-point of 24.5 °C as soon as the sun appears. It heats at 100 %
     in the early morning (a spike around 06:30) and then has to ventilate the surplus at noon.
2. **The PID schedule over-delivers.** It must be safe on every day without knowing the weather, so on sunny
   days its daily mean ends at 23.2–23.5 °C instead of 22 °C. The NN-MPC ends at 22.4–22.6 °C. Every degree of
   unnecessary daily mean costs the losses UA·ΔT.
3. **A cooler night loses less heat.** Losses are proportional to T − T_out.

**Where the saving is small.** On cloudy winter days there is little sun to integrate, and the heater runs
almost all day for both controllers. The saving there is 1–3 % (Kyrgyz January days, synthetic winter).

**The one day the NN-MPC loses** is Bishkek, 7 Jul: 29.7 vs 28.2 kWh (+5 %). On that hot day almost no heating
is needed, and the 1.5 kWh difference is split between the heater and the fans.

<img src="report_figures/fig13_ti_day_bishkek.png" width="72%" alt="Temperature integration, Bishkek">

*Figure 13. Temperature integration, Bishkek 8 Apr 2024 (real weather): 218 kWh (NN-MPC) vs 269 kWh (PID
schedule) vs 289 kWh (PID 22 °C).*

**A visible weakness: pre-heating at midnight.**
- At midnight the NN-MPC heats to 24–25 °C and then lets the air cool to 18 °C before dawn (Figure 13).
- At that time its 6-hour horizon does not yet reach the morning sun. The TI term counts the rest of the day at
  22 °C, so it makes up the expected shortfall within the horizon with an early warm period.
- A longer horizon would avoid this and save more, but it needs a network that predicts well beyond
  6 hours (Section 4.2).

**Meeting the requirement.**
- The NN-MPC holds the daily mean within 0.02 °C of 22 °C on every day. The PID schedule misses it by up to
  0.13 °C on 3 days, which, if anything, favours the PID in energy.
- The 18 °C limit is a steep penalty, not a hard constraint. The NN-MPC touches it on 13 of 27 days, by at
  most 0.15 °C (0.44 °C·h in total).
- Hours outside 18–27 °C are about the same: 84.1 vs 83.3 h, almost all summer afternoons above 27 °C that
  no controller without cooling can avoid.

<img src="report_figures/fig14_savings_per_day.png" width="100%" alt="Savings per day">

*Figure 14. Energy of NN-MPC relative to PID per evaluation day: holding 22 °C (left) and temperature
integration (right).*

<img src="report_figures/fig15_kyrgyz_days.png" width="100%" alt="Kyrgyz days">

*Figure 15. Daily energy on the 12 Kyrgyz evaluation days of 2024.*

**Kyrgyzstan** (Figure 15):
- **January** needs 530–830 kWh/day for the 100 m² house, and TI saves only 1–3 %.
- **April** is where TI pays the most: Bishkek −19 %, Cholpon-Ata −20 %, Osh −18 %, Naryn −12 % against the PID
  schedule. Nights are cold and days sunny.
- **July** needs almost no heating except in Naryn and Cholpon-Ata, where TI saves 12 % and 36 %.

### 4.6 Real-time operation

<img src="report_figures/fig16_latency.png" width="80%" alt="Compute time">

*Figure 16. Controller time per step over MQTT on the 4 standard days (1152 steps each).*

| Controller, over MQTT | Mean | 95 % of steps under | Slowest step | Over 500 ms |
|---|---|---|---|---|
| PID | < 0.1 ms | < 0.1 ms | 0.5 ms | 0 |
| NN-MPC, hold 22 °C (1 h horizon) | 20.1 ms | 40.6 ms | 95 ms | 0 |
| NN-MPC, band (1 h) | 19.1 ms | 38.0 ms | 91 ms | 0 |
| NN-MPC, TI (6 h horizon, 30-min blocks) | 102.6 ms | 223 ms | 372 ms | 0 |

| NN-MPC horizon (4 standard days) | 0.5 h | 1 h | 2 h |
|---|---|---|---|
| Energy | 891.1 kWh | 889.8 kWh | 890.3 kWh |
| Compute time mean / max (spring day, measured alone) | 7 / 24 ms | 22 / 62 ms | 81 / 291 ms |

- **All controllers meet the 500 ms budget on the PC**, and all MQTT runs received 288 of 288 commands.
- **The TI controller is 5× slower** than the 1-hour NN-MPC. It has the same 24 decision variables, but each
  cost evaluation chains the network 72 times instead of 12.
- **SLSQP did not converge** within 100 iterations on 34 of 7776 TI steps (0.4 %). The best plan found was
  applied.
- **At a fixed set-point the horizon does not change the energy**, so the 1-hour horizon is kept for those
  objectives; the time grows with the horizon.
- A Raspberry Pi 4 was not available, and its CPU is several times slower than the PC. The 1-hour NN-MPC
  should fit the budget there. The TI variant may need fewer iterations or a solver generated as C code by
  CasADi.

### 4.7 Status against the plan's criteria

| Criterion | Target | Result | Status |
|---|---|---|---|
| Network accuracy (temperature, 5 min) | < 0.5 °C | 0.049 °C | met |
| Energy saving of NN-MPC vs PID | ≥ 15 % | same set-point: +0.5 % (physically ≤ 0.1 % possible); temperature integration: −10.1 % vs PID schedule, −13.5 % vs PID 22 °C; standard days −17.1 %, real Texcoco −47.7 % | met on the standard and real Texcoco days, not on average |
| Temperature RMSE | ≤ 1.0 °C | cold side 0.03 °C; total 3.7 °C, dominated by summer overheating without cooling | met for the heating side |
| Compute time per NN-MPC step | < 500 ms | 20 ms mean / 95 ms max; TI 103 / 372 ms (PC) | met on PC |
| Monitoring of all sensors | T, RH, VPD, light, soil moisture | all logged every step | met |
| Real weather of Kyrgyzstan | 4 cities | 12 evaluation days 2024, 180 training days 2023 | met |

### 4.8 Limitations

- **The emulator** is a one-zone model calibrated on 6 unheated days of one greenhouse in Mexico, and its
  actuator parameters are assumed. The cross-validation and the sensitivity study (Section 4.1) show that the
  conclusions do not depend on these parameters, but a test on a real heated greenhouse is still missing.
- **The forecast is ideal:** the NN-MPC receives the actual future weather. A real forecast error would reduce
  the TI saving.
- **No sensor noise or actuator delay** is modelled. This favours the high PID gain (Kp 120 %/°C).
- **The network learns the emulator.** On real days its 1-hour error is 2.1 °C, and beyond 6 hours it is too
  inaccurate for planning.
- **The real day of 16 Sep** is both the validation day of the network training (early stopping) and an
  evaluation day of the controllers. Its weather is not in the training data.
- **The TI limits are soft** (18 °C was undershot by up to 0.15 °C), and the 6-hour horizon causes the
  midnight pre-heating.
- **The TI baseline** is the best *fixed* day/night schedule. A rule-based controller that also used a weather
  forecast would narrow the gap.
- **Compute times** were measured on a PC, not on the target device.

## 5. Conclusion

### 5.1 Summary of findings

All stages of the plan are implemented and tested:
- a calibrated and validated greenhouse emulator;
- real weather of Kyrgyzstan;
- a surrogate neural network;
- tuned PID baselines;
- an NN-MPC with three objectives.

They are connected through an MQTT loop like a real installation and compared on 27 days with paired
statistics.

- **The emulator** reproduces the real week with 2.1 °C temperature RMSE (R² 0.90), 2.3 °C on days left out of
  the fit. Its parameters are plausible, and the conclusions hold under ±30 % changes of the uncertain ones.
- **The network** predicts 5 minutes ahead with 0.049 °C error. Training on heated (warm-start) days was
  necessary for it to work inside the controller: the error up to 6 hours was halved.
- **With a fixed set-point the NN-MPC cannot save energy, and no controller can:** +0.5 % against the PID, with
  ≤ 0.1 % physically possible. Its advantage there is quality: 26 % lower cold-side error, 24 % smoother
  heater, 5 % more hours in the comfort band.
- **With temperature integration the NN-MPC uses its forecast to save 10.1 %** against the best fixed day/night
  PID schedule (25 of 26 days) and **13.5 %** against the constant 22 °C PID (26 of 26). The saving is largest
  on sunny days and in spring (up to 36–48 %) and smallest in cloudy winters (1–3 %).
- **The step takes 20 ms on average (103 ms for TI)**, within the 500 ms budget on a PC.

The NN-MPC's advantage in resources therefore comes from using its prediction where the goal leaves freedom
(when to heat, how far the night may cool), not from tracking a fixed set-point better.

### 5.2 Potential improvements

1. **Longer and more reliable prediction.** A network that also estimates the hidden floor temperature (for
   example an LSTM or a state observer) would allow 12–24-hour horizons. That would remove the midnight
   pre-heating and increase the TI saving.
2. **Day/night electricity tariff.** With cheaper night energy the NN-MPC can charge the floor heat store at
   night. This saves money even at a fixed set-point.
3. **Heat pump with a temperature-dependent COP.** Heating in the warmer hours then saves real kWh, a decision
   only a predictive controller can make.
4. **Robustness:** weather-forecast errors, sensor noise and actuator delays in the emulator; measuring how
   much of the TI saving survives.
5. **Humidity and VPD in the NN-MPC objective;** cooling or shading for summer, so that the temperature limits
   can also be met then.
6. **A second, established greenhouse model** (GreenLight [13], based on [12]) behind the same interface, to
   confirm the conclusions on an independent model.
7. **A stronger rule-based TI baseline** with a weather forecast.
8. **Measurement on a Raspberry Pi 4,** with the CasADi-generated C code of the cost function.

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
