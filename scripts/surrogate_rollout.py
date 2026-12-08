"""
How far ahead can the MPC trust its network? Open-loop rollouts on closed-loop data.

The surrogate is started from the true state and driven with the actuator settings and weather that were
actually applied in a closed-loop PID run (results/comparison/logs/pid_heat_vent__*.csv, all 27 evaluation
days); its temperature is compared with the emulator's after 1, 3, 6 and 12 h. Starts every hour.
This is the situation inside the MPC (a warm greenhouse under control), unlike the test set of
train_surrogate.py (mostly free-running episodes).

Two networks are compared: the current one (trained with warm-start episodes) and the earlier one
trained on cold starts only (models/old_coldstart/), if it is there.

    python scripts/surrogate_rollout.py   # ~1 min -> results/surrogate/rollout_closed_loop.csv
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np
import pandas as pd
import torch

from src.models.architecture import SurrogateModel
from src.utils.config import ensure_dir, load_config, resolve_path

HORIZONS = {"1h": 12, "3h": 36, "6h": 72, "12h": 144}
LOGS = "results/comparison/logs"
CONTROLLER = "pid_heat_vent"


# Errors (predicted − true temperature) of every rollout: at the end of each horizon and of its mean
def rollouts(model: SurrogateModel, logs: list[Path]) -> pd.DataFrame:
    n_max = max(HORIZONS.values())
    rows = []
    with torch.no_grad():
        for f in logs:
            log = pd.read_csv(f)
            for start in range(0, len(log) - n_max, 12):
                seg = log.iloc[start:start + n_max + 1]
                s0 = torch.tensor(seg.iloc[[0]][list(model.state_names)].to_numpy(float), dtype=torch.float32)
                u = torch.tensor(seg[list(model.control_names)].to_numpy(float)[None, :n_max], dtype=torch.float32)
                w = torch.tensor(seg[list(model.weather_names)].to_numpy(float)[None, :n_max], dtype=torch.float32)
                pred = model.rollout(s0, u, w)[0, :, 0].numpy()
                true = seg["temperature"].to_numpy(float)[1:n_max + 1]
                row = {"day": f.stem.split("__")[1], "start_h": start / 12}
                for k, h in HORIZONS.items():
                    row[f"err_end_{k}"] = pred[h - 1] - true[h - 1]
                    row[f"err_mean_{k}"] = pred[:h].mean() - true[:h].mean()
                rows.append(row)
    return pd.DataFrame(rows)


def main():
    cfg = load_config()
    current = resolve_path(cfg["nn"]["model_path"])
    models = {"warm-start training (current)": current,
              "cold-start training (earlier)": current.parent / "old_coldstart" / current.name}
    logs = sorted(resolve_path(LOGS).glob(f"{CONTROLLER}__*.csv"))
    if not logs:
        raise SystemExit(f"no {CONTROLLER} logs in {LOGS}: run scripts/run_comparison.py first")
    rows = []
    for label, path in models.items():
        if not path.exists():
            print(f"  skipped {label}: {path} not found")
            continue
        df = rollouts(SurrogateModel.load(path), logs)
        for k in HORIZONS:
            e, m = df[f"err_end_{k}"], df[f"err_mean_{k}"]
            rows.append({"model": label, "horizon": k, "hours": HORIZONS[k] / 12, "rollouts": len(df),
                         "end_rmse_c": float(np.sqrt((e ** 2).mean())), "end_bias_c": float(e.mean()),
                         "end_p95_abs_c": float(e.abs().quantile(0.95)),
                         "mean_rmse_c": float(np.sqrt((m ** 2).mean())), "mean_bias_c": float(m.mean())})
    out = pd.DataFrame(rows)
    path = ensure_dir("results/surrogate") / "rollout_closed_loop.csv"
    out.to_csv(path, index=False)
    print(out.round(3).to_string(index=False))
    print(f"\nsaved {path}")


if __name__ == "__main__":
    main()
