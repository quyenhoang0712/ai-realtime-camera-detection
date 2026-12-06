# Model Card — PIP Terminal Tutor Intent Classifier (`pip-intent-v1.0`)

## 1. Model Overview

- **Model Version**: `pip-intent-v1.0`
- **Selected Architecture**: `LogisticRegression(C=4.0, class_weight="balanced", random_state=42)` over `FeatureUnion([TfidfVectorizer(word 1–2 grams, max_features=1800), TfidfVectorizer(char_wb 3–5 grams, max_features=2200)])` (4,000 total features).
- **Runtime**: 100% on-device client-side browser inference (`web/src/pip/tutor/intentClassifier.ts`), zero CUDA required, zero external paid LLM APIs.
- **Exported Bundle Size**: `624.63 KB` uncompressed JSON (`web/src/pip/tutor/intentModel.json`).
- **Selection Criterion**: Selected strictly on **Validation Macro-F1** (`0.9895`), never training accuracy.
- **Dependencies**: `scikit-learn==1.7.2`, `numpy==2.3.5`, `scipy==1.16.3`, `random_seed=42`.

## 2. Intended Use & Scope

- Classifies bilingual English and Vietnamese (with diacritics, without diacritics, abbreviations, and typos) Softlab Terminal tutor queries into 12 intents (`advanced_usage`, `beginner_tutorial`, `command_explanation`, `command_identification`, `command_syntax`, `contextual_recommendation`, `error_recognition`, `feature_discovery`, `natural_language_request`, `room_navigation`, `typo_correction`, `unknown_unsupported`).
- Pairs with Softlab's Damerau-Levenshtein Command Error Corrector, Bayesian Knowledge Tracing (BKT), and Disjoint LinUCB Adaptive Teaching Engine.
- **Safety invariant**: Never auto-executes commands. Suggestions always require explicit user confirmation.

## 3. Offline Evaluation Summary (Synthetic Group-Split Benchmark)

> **Important**: Metrics below are **offline evaluation on synthetic template-group splits** (`train=1785`, `val=382`, `test=387`, zero `template_group` overlap). Real-user accuracy on unconstrained free-form queries will be lower and requires live user evaluation.

| Model / Baseline | Val Accuracy | Val Macro-F1 | Test Accuracy | Test Macro-F1 | Unknown Rejection Recall | Python Latency (ms/sample) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Frequency Baseline | 0.1990 | 0.0277 | 0.2041 | 0.0283 | 0.0000 | — |
| Rule-based Baseline | 0.5052 | 0.5887 | 0.4832 | 0.5509 | 0.3158 | — |
| Multinomial Naive Bayes | 0.9503 | 0.9547 | 0.9406 | 0.9413 | 0.9474 | 0.0008 |
| **Logistic Regression (Selected)** | **0.9921** | **0.9895** | **0.9871** | **0.9827** | **0.9737** | **0.0010** |
| Linear SVM (`LinearSVC`) | 0.9869 | 0.9811 | 0.9922 | 0.9894 | 0.9737 | 0.0008 |
| **Exported Browser Model (LR)** | — | — | **0.9871** | **0.9827** | **0.9737** | **1.6169** (Python ref) |

### Per-Class Test F1 (Exported Browser Model, $N = 387$)

- `advanced_usage`: 1.0000
- `beginner_tutorial`: 0.8667
- `command_explanation`: 1.0000
- `command_identification`: 0.9875
- `command_syntax`: 1.0000
- `contextual_recommendation`: 1.0000
- `error_recognition`: 1.0000
- `feature_discovery`: 0.9697
- `natural_language_request`: 0.9825
- `room_navigation`: 1.0000
- `typo_correction`: 1.0000
- `unknown_unsupported`: 0.9867

## 4. Limitations & Risks

1. **Synthetic training distribution**: High offline Macro-F1 (`0.9827`) reflects synthetic bilingual templates and will degrade on novel slang, multi-intent compound sentences, or domain-shifted phrasing not seen in `pip-tutor-dataset-v1.0`.
2. **Closed Softlab vocabulary**: Out-of-scope OS commands and general knowledge queries are rejected (`unknown_unsupported`) via class prediction and `confidenceThreshold = 0.28`, but borderline queries may occasionally misclassify.
3. **Privacy**: No raw user inputs, passwords, or tokens are transmitted off-device or stored in the intent model.

## 5. Retraining Instructions (MacBook M1 8 GB RAM, CPU-only)

```bash
bash ml/pip_tutor/run_pipeline.sh
```
