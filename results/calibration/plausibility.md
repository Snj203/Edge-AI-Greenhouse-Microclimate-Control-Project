# Emulator parameters vs typical values (draft for the final report)

Per m² of floor. "fit" = calibrated on the Texcoco week (heater and vents off), "assumed" = not
identifiable from that week. Cross-validation spread = range of the value over the 6 leave-one-day-out
fits (results/calibration/cv.csv), relative to the full-week fit.

| Parameter | Ours | Typical / check | Verdict |
|---|---|---|---|
| Cover heat loss `heat_loss_coeff` | 9.22 W/(m²·K) floor (fit; CV 0.95–1.20×) | single plastic or single glass ≈ 6.2 W/(m²·K) of **cover** area, double PE ≈ 4.0 (ASAE EP406 table; MSU: 1.1 Btu/h·ft²·°F). Cover/floor area ratio of 1.2–1.5 → 7.4–9.3 per m² floor | plausible for a single-layer cover |
| Leakage `leak_ach` (+ wind 0.078 per km/h) | 0.46 1/h closed (fit; CV 0.91–1.39×) → ≈ 1.2 1/h at 10 km/h wind | tight new houses ≈ 0.5–1 1/h, older ones 1–4 1/h (ASAE EP406 infiltration table — TO VERIFY against the standard before citing) | plausible |
| Air-node heat capacity `thermal_capacity` | 128 kJ/(m²·K) (fit; CV 0.94–1.07×) | air alone: 3 m × 1.2 kg/m³ × 1005 J/(kg·K) = 3.6 kJ/(m²·K) | lumped: includes plants, structure, benches, top soil (≈ 35× air) — usual for a one-node air model, stable across folds |
| Floor store `floor_capacity` | 2.48 MJ/(m²·K) (fit; **CV 0.41–1.21×**, at the 3 MJ bound in 2 folds) | moist soil ρc ≈ 2–2.5 MJ/(m³·K) → ≈ 1 m of soil; daily damping depth of soil only ≈ 0.1–0.15 m (√(2α/ω) with α ≈ 0.5·10⁻⁶ m²/s, own estimate) | **weakly identified** (floor not measured) → ±30 % in the sensitivity study |
| Solar gain `solar_gain_factor` | 0.44 (fit; CV 0.97–1.10×) | cover transmission 0.6–0.8, part of it goes to the floor and to evaporation | plausible |
| Max ventilation `vent_max_ach` | 30 1/h (assumed) | fan design ≈ 60 1/h (one air volume per minute, UF/IFAS AE030, UMass, NSW DPI) | **conservative** (half the design rate) → summer overheating is partly a property of the emulated house; ±30 % in the sensitivity study |
| Heater `heater_max_power` | 500 W/m² (assumed; was 300) | design load = U·ΔT: (9.22 + 0.46) W/(m²·K) × (22 − (−26.6)) K ≈ 470 W/m² for the coldest hour of the training data (Bishkek, Jan 2023); ≈ 350 W/m² for the coldest evaluation night (−14 °C) | consistent with the cover; a double-layer cover would need about half |
| Light `light_transmission` | 0.22 µmol/(m²·s) per W/m² (fit) | ≈ 2.0–2.1 µmol/J PAR in sunlight × 0.6–0.8 transmission ≈ 1.2–1.7 | low: the Texcoco house / sensor is shaded; affects only the light output, not the temperature |

Cross-validation (leave one day out, temperature/humidity parameters refitted without the day):

| Day | RMSE T in sample | RMSE T held out | R² held out | RMSE RH held out |
|---|---|---|---|---|
| 12 Sep | 2.04 | 2.26 | 0.69 | 6.2 |
| 13 Sep | 2.44 | 2.52 | 0.85 | 4.9 |
| 14 Sep | 2.22 | 2.45 | 0.92 | 4.6 |
| 15 Sep | 1.79 | 2.00 | 0.92 | 4.9 |
| 16 Sep | 1.97 | 2.07 | 0.93 | 4.4 |
| 17 Sep | 2.50 | 2.62 | 0.59 | 6.9 |
| mean | 2.16 | 2.32 | | |

Held-out error is only 7 % above in-sample: the fit does not over-fit one day. The ≈ 2 °C error itself
is the limit of a one-zone model with free-floating (unheated, unvented) data; the controllers are compared
on the same emulator, so this error does not favour either of them.

Sources: ASAE EP406 "Heating, ventilating and cooling greenhouses" (copy: ceac.arizona.edu/sites/default/files/ASAE%20-.pdf);
A. J. Both, "Greenhouse glazing", MSU (canr.msu.edu/floriculture/uploads/files/AJBothGreenhouseGlazing.pdf);
UF/IFAS AE030 "Fan ventilation for greenhouses" (edis.ifas.ufl.edu/publication/AE030);
UMass Extension "Ventilation for greenhouses"; NSW DPI "Ventilation in greenhouses".
