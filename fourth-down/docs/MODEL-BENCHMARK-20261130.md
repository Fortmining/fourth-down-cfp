# Historical comparison rerun — November 30, 2026

The existing version-pinned historical preparation and comparison scripts were rerun with `resume-shadow-v1.2.0`, using eight complete 2025 input vintages and 287 next-seven-day FBS game outcomes. No production model or notification setting was changed.

| Ordering | Agreement with evaluated winners |
| --- | ---: |
| Main 35/35/10/20 candidate | 200/287 (69.7%) |
| Resume-first 40/40/10/10 | 199/287 (69.3%) |
| Poll-heavy 30/30/10/30 | 198/287 (69.0%) |
| Colley FBS-only control, same games | 203/287 (70.7%) |

The main candidate ties current win percentage on the same 250 comparable games (180 correct each) and ties the published-poll control on its 89 comparable games (71 each). On the 13 disagreements against the Colley control, the candidate alone is correct five times and the control alone eight times. These small differences do not justify selecting new weights or asserting superiority.

This measures whether the higher-ordered team won, not calibrated game probabilities, committee selection accuracy, bracket accuracy or CFP qualification. Historical poll editions were retrieved later and conservatively lagged by 24 hours. Git commit dates establish archived input versions rather than first-publication receipts. Samples overlap and are small. No weights were tuned using the outcomes.

The compact aggregate and exact vintage commit IDs are retained in [the benchmark artifact](data/model-benchmark-20261130.json). Inputs were prepared with `scripts/prepare-historical-shadow.py` into a private temporary directory, then evaluated by `scripts/historical-shadow.mjs`; both used `SHADOW_MODEL_VERSION=resume-shadow-v1.2.0`. No R runtime, paid service, new schedule or production writer was used.

Recommendation: retain the existing weights, keep official rankings separate from projections, and require a larger independent selection benchmark before describing any output as validated CFP probabilities.
