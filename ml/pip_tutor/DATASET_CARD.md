# Dataset Card — PIP Terminal Tutor Dataset (`pip-tutor-dataset-v1.0`)

## 1. Provenance & Composition

- **Dataset Version**: `pip-tutor-dataset-v1.0`
- **Source**: `synthetic_template_v1` — generated deterministically (`SEED = 42`) from Softlab's live Command Registry (`web/src/config/commandNames.ts`, `web/src/rooms/registry.ts`, `web/src/pip/commands/pipCommands.ts`) via `ml/pip_tutor/extract_knowledge.py` and `ml/pip_tutor/generate_dataset.py`.
- **Separation from Live Telemetry**: Strictly offline synthetic training data. Never mixed with live user interaction data stored in browser IndexedDB/localStorage.
- **Total Validated Samples**: **2,554** (`en`: 1,158 · `vi`: 1,396 — including Vietnamese with diacritics, without diacritics, abbreviations, and realistic typos).

## 2. Schema

Each JSONL record in `data/dataset_all.jsonl`, `train.jsonl`, `val.jsonl`, and `test.jsonl` contains:
`sample_id`, `language`, `user_input`, `intent`, `target_command`, `context`, `difficulty`, `explanation`, `expected_action`, `source`, `validation_status`, and `template_group` (for leak-free splitting).

## 3. Validation & Quality Checks

- **Raw generated samples**: 2,594
- **Exact duplicates removed**: 40
- **Invalid Softlab commands rejected**: 0 (100% of non-null `target_command` values verified against `terminal_knowledge.json`)
- **Cross-intent near-duplicate conflicts (Jaccard >= 0.90)**: 0
- **Leakage-resistant splitting**: Stratified by `template_group` (70% train = 1,785 / 15% val = 382 / 15% test = 387) with strict disjoint-group assertions.

## 4. Class Distribution (12 Intents)

| Intent | Samples |
| --- | ---: |
| `command_identification` | 525 |
| `natural_language_request` | 378 |
| `typo_correction` | 317 |
| `command_explanation` | 255 |
| `unknown_unsupported` | 240 |
| `command_syntax` | 180 |
| `error_recognition` | 138 |
| `beginner_tutorial` | 112 |
| `room_navigation` | 111 |
| `feature_discovery` | 110 |
| `advanced_usage` | 106 |
| `contextual_recommendation` | 82 |

## 5. Known Limitations

- Template-generated synthetic data does not capture the full long-tail linguistic diversity of real users.
- Class counts are mildly imbalanced (82 to 525), addressed during training with `class_weight="balanced"` and evaluated via **Macro-F1**.
- As Softlab adds new commands or rooms, re-run `bash ml/pip_tutor/run_pipeline.sh` to keep the Knowledge Base and exported browser model synchronized.
