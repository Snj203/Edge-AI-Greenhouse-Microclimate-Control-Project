# Edge-AI Greenhouse Microclimate Control

Neural-network model predictive control (NN-MPC) compared with PID control for a greenhouse.
The controllers are tested on a self-written, physics-based emulator, calibrated to one week of real data from a
greenhouse in Texcoco, Mexico. They are evaluated on 27 days of weather:
- synthetic days;
- real Texcoco days;
- real 2024 weather of four Kyrgyz cities.

Everything runs on a PC: the emulator, the controllers and an MQTT broker (Eclipse Mosquitto) between them, as
in a real sensor → controller → actuator setup.

**Research question:** how does NN-MPC compare to PID in energy use and climate stability?

The dataset analysis and the emulator calibration use the measured Texcoco week. All controller results are
simulated.

## Final submission

| File | Content |
|---|---|
| [reports/final/report.pdf](reports/final/report.pdf) | Final report with the 4 key figures (17 pages). Source: [report.md](reports/final/report.md). The longer earlier version with all 16 figures is kept in [reports/final/old/](reports/final/old/). |
| [reports/final/greenhouse_final.pptx](reports/final/greenhouse_final.pptx) | Presentation, 22 slides. |
| [reports/final/greenhouse_editorial.pptx](reports/final/greenhouse_editorial.pptx) | Alternative presentation in an editorial style, 24 slides. |
| [reports/final/greenhouse_report.pptx](reports/final/greenhouse_report.pptx) | Presentation that follows the final report section by section, with its 4 key figures, 28 slides. |
| [reports/midterm/](reports/midterm/) | Midterm report and presentation. Their numbers are replaced by the final ones (see the report, Section 1.4). |
| [web/](web/) | Interactive day replay (static website), see below. |

## Interactive day replay

[web/](web/) is a static website. It shows two greenhouses side by side, one with the PID and one with the NN-MPC,
and replays a simulated 24-hour run in 5-minute steps. For each greenhouse it shows:
- the air temperature as colour;
- the heater glow and the vent opening;
- the energy used so far;
- the NN-MPC's planning window.

Synced charts sit below, then the day totals. A collapsible guide, "How to read the charts", explains each chart and
what to look for; the link under the page header opens it.
- **Days and goals:** all 27 evaluation days, with the goals "hold 22 °C", "comfort band 21–23 °C" and "temperature
  integration". The coldest day also has the 300 W/m² heater runs.
- **Stories:** four prepared stories open the most telling moments.
- **Links:** the state is kept in the URL (`#goal=ti&day=kg_bishkek_2024-04-08&t=84`), so a link opens the same
  moment.

All values come from the saved run logs and the day totals of the report. The page needs no build step and no
JavaScript libraries.

```powershell
python scripts/export_replay.py          # logs -> web/data/ (checks that every log ends at the report's kWh)
python -m http.server -d web 8000        # view locally at http://localhost:8000 (not as a file:// page)
```

**Cloudflare Pages** offers two ways to publish it:
- connect the repository with an empty build command and `web` as the build output directory;
- or upload the folder directly with `npx wrangler pages deploy web`.

## Main results

- **At a fixed set-point no controller can save energy.** Holding 22 °C on 27 days:
  - the NN-MPC uses +0.47 % energy (7761 vs 7725 kWh);
  - it holds the temperature better: −26 % cold-side error, −24 % heater movement, +5 % hours in 21–23 °C;
  - the tuned PID is below 22 °C by only 7.5 °C·h in total. That is worth about 0.1 % of the energy, the most
    any controller could save at this set-point.
- **Energy is saved when the goal allows freedom.** The goal is temperature integration (TI): the daily mean must
  be at least 22 °C and the temperature must stay within 18–27 °C. The NN-MPC uses its weather forecast to let the
  sun do the heating:
  - **−10.1 % energy against the best fixed day/night PID schedule.** It is lower on 25 of 26 days; the 95 % CI
    of the daily difference is −33 … −18 kWh.
  - **−13.5 % against the PID that holds 22 °C.**
  - The saving is largest on sunny spring days (Kyrgyz April −12 … −20 %). It is 1–3 % on cloudy winter days.
- **The emulator is a sound test bed.**
  - The temperature error is 2.32 °C on days left out of the fit, against 2.16 °C on fitted days.
  - The parameters are physically plausible.
  - Both conclusions keep their sign when four uncertain parameters change by ±30 % (TI: −13.0 … −13.5 %).
- **The heater size is a hardware limit, not a control problem.** Take the coldest day (Naryn, 9 January 2024)
  with a 300 W/m² heater. Both controllers run the heater at 100 % for 18.5 h, and the air falls to 13.6 °C for
  both. The final emulator uses 500 W/m².
- **Real time.** The NN-MPC step takes 20 ms on average (95 ms at most). The TI variant with a 6-hour horizon
  takes 103 ms (372 ms at most). Both are under the 500 ms budget, with 288 of 288 MQTT commands received on
  every run.

| Plan criterion | Target | Result |
|---|---|---|
| Network accuracy (temperature, 5 min) | < 0.5 °C | 0.049 °C (met) |
| Energy saving of NN-MPC vs PID | ≥ 15 % | Met on the standard days (−17.1 %) and the real Texcoco days (−47.7 %), both under TI against the PID that holds 22 °C. On average: −10.1 % / −13.5 % under TI; +0.5 % at the same set-point. |
| Temperature RMSE | ≤ 1.0 °C | Cold side 0.03 °C (met). Total 3.7 °C, which comes from summer overheating, because the greenhouse has no cooling. |
| Compute time per NN-MPC step | < 500 ms | 20 / 95 ms mean / max; TI 103 / 372 ms (met, measured on a PC) |
| Real weather of Kyrgyzstan | 4 cities | 12 evaluation days in 2024, 180 training days in 2023 (met) |

## Status

| Part | Content | Status |
|---|---|---|
| 1 | Environment and MQTT, dataset analysis, greenhouse emulator and its calibration | done |
| 2 | Surrogate neural network that predicts the greenhouse 5 minutes ahead | done |
| 3 | PID baseline and the experiment setup | done |
| 4 | NN-MPC controller and a first comparison with PID (midterm) | done |
| 5 | Real weather of Kyrgyzstan (Open-Meteo), network retrained with Kyrgyz and warm-start days | done |
| 6 | Full comparison: 27 days, warm start for each controller, comfort-band and TI objectives, PID day/night schedule, paired statistics, horizon study | done |
| 7 | Emulator validation: leave-one-day-out calibration, plausibility of the parameters, ±30 % sensitivity | done |
| 8 | Figures, final report, presentations | done |

## Setup (Windows)

You need Python **3.14** (PyTorch has no 3.15 build yet) and Eclipse Mosquitto running on `localhost:1883`.

```powershell
py -V:3.14 -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
python scripts/check_env.py        # packages, PyTorch, dataset, MQTT broker
python -m pytest tests             # 61 tests (~30 s)
```

Run all commands from the project root.

## Commands

The order of the table is the order of the full pipeline. Each script writes into its own folder, so earlier
results are kept.

| What | Command | Output |
|---|---|---|
| Dataset analysis | `python scripts/eda_dataset.py` | `results/eda/` |
| Kyrgyz weather from Open-Meteo (the files are already in the repository) | `python scripts/fetch_weather.py [--force]` | `data/weather/kg/` |
| Calibrate the emulator (~1 min); leave-one-day-out check with `--cv` | `python scripts/calibrate_emulator.py [--write-config] [--cv]` | `results/calibration/` |
| Emulator without control, all weather profiles | `python scripts/plot_open_loop.py` | `results/emulator/` |
| Training data for the network | `python scripts/prepare_training_data.py` | `data/processed/` |
| Train and evaluate the network | `python scripts/train_surrogate.py` | `models/`, `results/surrogate/` |
| Network error over 1–12 h in closed loop | `python scripts/surrogate_rollout.py` | `results/surrogate/` |
| Tune the PID gains | `python scripts/tune_pid.py [--write-config]` | `results/pid/` |
| Tune the PID day/night schedule for TI | `python scripts/tune_pid_ti.py [--write-config]` | `results/pid/tuning_ti.csv` |
| Tune the NN-MPC move penalty γ | `python scripts/tune_mpc.py [--objective band] [--write-config]` | `results/mpc/` |
| **Full comparison:** 27 days × all controllers, 4 standard days over MQTT, statistics | `python scripts/run_comparison.py [--quick]` | `results/comparison/` |
| Sensitivity: emulator parameters ±30 % | `python scripts/sensitivity.py` | `results/sensitivity/` |
| Coldest day with the 300 W/m² heater (~1 min) | `python scripts/winter_capacity.py` | `results/winter_capacity/` |
| Figures of the report and `greenhouse_final.pptx` (the report uses copies in `reports/final/report_figures/`) | `python scripts/plot_results.py` | `results/final/` |
| Figures of `greenhouse_editorial.pptx` | `python scripts/plot_editorial.py` | `results/final/editorial/` |
| Report PDF (needs `pip install markdown` and Chrome or Edge) | `python reports/final/build_pdf.py` | `reports/final/report.pdf` |
| Data of the interactive day replay | `python scripts/export_replay.py` | `web/data/` |
| Live demo (two terminals) | `python scripts/run_controller.py --controller nn_mpc` and `python scripts/run_emulator.py --warm --forecast 12 --interval 0.2` | console, `results/emulator/` |

To watch the MQTT traffic: `mosquitto_sub -t "greenhouse/#" -v`

**Midterm scripts.** These still work and run on the 4 standard profiles:
- `run_pid_baseline.py`;
- `run_nn_mpc.py`;
- `compare_controllers.py`;
- `demo_controller.py`.

The files directly in `results/` (`comparison.csv`, `pid_baseline.csv`, `nn_mpc_runs.csv`) are the midterm
results with the 300 W/m² heater. Earlier models and results are kept in the `old*/` folders.

**Presentations.** The `.pptx` files are already built. To rebuild them you need Node.js:
1. Run `npm install pptxgenjs react-icons react react-dom sharp` in any folder.
2. Set `NODE_PATH` to the `node_modules` folder of that install.
3. Run `node reports/final/build_deck.js`, `node reports/final/build_deck_editorial.js` or
   `node reports/final/build_deck_report.js` (the last one uses only `reports/final/report_figures/`).

## Dataset

The data come from the Texcoco greenhouse, 11–17 September 2025: 1926 records every 5 minutes. They include
indoor sensors and outdoor weather from Open-Meteo. Findings that shaped the project are in
[results/eda/eda_summary.md](results/eda/eda_summary.md):

- The first 137 rows were recorded before the sensors were installed in the greenhouse and are excluded.
- VPD and lux are calculated from other sensors (temperature/humidity and PPFD), not measured separately.
- The real greenhouse has no heating or ventilation records. The indoor temperature is below 20 °C for 55 % of
  the time and above 24 °C for 32 % of the time.

**Kyrgyz weather:** hourly Open-Meteo archive data for Bishkek, Osh, Naryn and Cholpon-Ata, for January, April
and July ([data/weather/kg/](data/weather/kg/)).
- 2023 is used to train the network and to tune the controllers.
- 2024 is used only for evaluation: one day per city and month.

## Method in brief

Full details are in the [report](reports/final/report.md), Section 2.

- **Emulator** ([greenhouse_emulator.py](src/emulator/greenhouse_emulator.py)): an energy and water balance per
  m² of floor.
  - **States:** air temperature, water vapour, a floor heat store, soil temperature and soil moisture.
  - **Actuators:** heater (500 W/m² at 100 %) and ventilation (30 air changes/h at 100 %), each 0–100 %.
    Energy is counted in kWh for a 100 m² greenhouse.
  - **Calibration:** fitted on the free-running real week with the heater and vents off. The temperature RMSE
    is 2.14 °C (R² 0.90).
- **Surrogate network** ([architecture.py](src/models/architecture.py)): an MLP 12 → 64 → 32 → 6 that predicts
  the state 5 minutes ahead.
  - **Training:** 450 emulator days plus the real days. 70 % of the emulator days start from a heated
    greenhouse.
  - **Error:** 0.049 °C at 5 minutes; 0.42 °C at 1 hour in closed loop.
- **PID** ([controller_pid.py](src/controllers/controller_pid.py)): a heater loop and a vent loop, with
  anti-windup and an interlock (no venting while the heater is on).
  - **Gains:** found by grid search on 12 tuning days that are never used for evaluation. Heater
    Kp = 120 %/°C, Ki = 4 %/(°C·min), Kd = 0. The derivative term did not help, so the tuned controller is a PI.
  - **TI variant:** a day/night schedule, 20.5 / 24.5 °C.
- **NN-MPC** ([controller_nn_mpc.py](src/controllers/controller_nn_mpc.py)) works as follows:
  - **Planning:** every 5 minutes it minimises energy, the temperature deviation and the actuator movement
    (γ = 30) over the horizon, and applies only the first step.
  - **Model:** the network is rebuilt in CasADi for exact gradients and optimised with SciPy SLSQP.
  - **Forecast:** it receives an ideal weather forecast in every sensor message.
  - **Offset-free correction:** a bias term compensates the steady error of the network.
  - **Objectives:**
    - `track`: hold 22 °C, 1-hour horizon;
    - `band`: stay within 21–23 °C;
    - `ti`: temperature integration, 6-hour horizon in 30-minute blocks.
- **Experiment** ([experiment.py](src/controllers/experiment.py)):
  - **Warm start:** before each run, the day's weather is replayed for 7 days at the controller's own set-point.
  - **Pairs:** the controllers are compared in pairs with the same goal.
  - **Statistics:** per-day differences with a bootstrap 95 % CI, and days won and lost.
  - **Excluded days:** a day with the heater saturated for more than an hour is left out of the energy totals.

**MQTT topics:**
- `greenhouse/sensors/data` (emulator → controller; it also carries the weather forecast);
- `greenhouse/actuators/control` (controller → emulator);
- `greenhouse/emulator/status`.

In lockstep mode the emulator waits for the controller's reply at every step, so a run over MQTT gives exactly
the same result as direct calls (this is checked by a test).

## Limitations

- **The emulator** is a one-zone model calibrated on 6 unheated days of one greenhouse. Its actuator parameters
  are assumed. A test on a real heated greenhouse is still missing.
- **The forecast is ideal.** A real forecast error would reduce the TI saving.
- **No sensor noise and no actuator delay** are modelled. This favours the high PID gain.
- **The network learns the emulator.** On real days its 1-hour error is 2.1 °C, and beyond 6 hours it is too
  inaccurate for planning.
- **The TI baseline** is the best *fixed* day/night schedule. A rule-based controller that also used a forecast
  would narrow the gap.
- **No cooling**, so summer afternoons overheat with any controller.
- **CO₂ is not modelled.** Light and soil moisture are monitored, not controlled.
- **Compute times** were measured on a PC. A Raspberry Pi 4 was not available.

## Future work

- A network that also estimates the hidden floor temperature (an LSTM or a state observer), for horizons of
  12–24 hours.
- A day/night electricity tariff, and a heat pump with a temperature-dependent COP.
- Robustness: forecast errors, sensor noise and actuator delays.
- Humidity and VPD in the NN-MPC objective; cooling or shading for summer.
- A second, established greenhouse model (GreenLight) behind the same interface.
- A stronger rule-based TI baseline that uses a weather forecast.
- A measurement on a Raspberry Pi 4, with CasADi-generated C code.
