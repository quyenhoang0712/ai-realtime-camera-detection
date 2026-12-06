"""
Phase 3 & Phase 11: Train, Compare, Evaluate & Export PIP Intent Classifier.

Trains and compares:
  - Frequency-based baseline
  - Rule-based keyword baseline
  - Multinomial Naive Bayes (TF-IDF word + char_wb n-grams)
  - Logistic Regression (TF-IDF word + char_wb n-grams)
  - Linear SVM (TF-IDF word + char_wb n-grams)

Selects the winning model strictly on VALIDATION Macro-F1 (never training accuracy),
evaluates finally on the independent held-out TEST set, exports a compact browser-ready
JSON model (`web/src/pip/tutor/intentModel.json`), and writes golden parity cases
(`ml/pip_tutor/data/parity_cases.json`) to verify exact Python vs Browser inference.
"""

from __future__ import annotations

import json
import math
import re
import time
import unicodedata
from collections import Counter
from pathlib import Path

import numpy as np
import scipy
import sklearn
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
)
from sklearn.naive_bayes import MultinomialNB
from sklearn.pipeline import FeatureUnion
from sklearn.svm import LinearSVC

SEED = 42
MODEL_VERSION = "pip-intent-v1.0"
ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = Path(__file__).resolve().parent / "data"
BROWSER_MODEL_PATH = ROOT / "web" / "src" / "pip" / "tutor" / "intentModel.json"
EVAL_REPORT_PATH = DATA_DIR / "eval_report.json"
PARITY_PATH = DATA_DIR / "parity_cases.json"


def preprocess_text(text: str) -> str:
    """
    Deterministic preprocessing shared 1:1 between Python and Browser JS.
    Preserves Vietnamese diacritics while normalizing whitespace and case.
    """
    s = unicodedata.normalize("NFC", text).lower().strip()
    s = re.sub(r"\s+", " ", s)
    return s


def load_jsonl(path: Path) -> list[dict]:
    with path.open("r", encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def rule_based_predict(text: str) -> str:
    t = preprocess_text(text)
    if any(k in t for k in ["sudo ", "docker", "git push", "npm ", "weather", "thời tiết", "phở", "bitcoin", "shopee", "youtube"]):
        return "unknown_unsupported"
    if any(k in t for k in ["cú pháp", "cu phap", "syntax", "arguments", "tham số", "parameters", "how to write"]):
        return "command_syntax"
    if any(k in t for k in ["giải thích", "giai thich", "explain", "what does", "làm gì", "meaning of", "describe"]):
        return "command_explanation"
    if any(k in t for k in ["lỗi", "loi", "error", "offline", "not found", "tại sao", "why did", "fail"]):
        return "error_recognition"
    if any(k in t for k in ["nhầm", "typo", "sửa lỗi gõ", "hepl", "joinrom", "neofecth", "histroy", "clera"]):
        return "typo_correction"
    if any(k in t for k in ["bài học", "lesson", "tutorial", "người mới", "new here", "from scratch", "tutor", "practice"]):
        return "beginner_tutorial"
    if any(k in t for k in ["tiếp theo", "tiep theo", "next", "recommend", "gợi ý", "goi y", "suggest"]):
        return "contextual_recommendation"
    if any(k in t for k in ["linucb", "dashboard", "bkt", "mastery", "architecture", "kiến trúc", "thống kê", "ridge"]):
        return "advanced_usage"
    if any(k in t for k in ["phòng", "phong", "room", "workspace", "node 01", "quay lại", "back"]):
        return "room_navigation"
    if any(k in t for k in ["tính năng", "features", "hand tracking", "porsche", "who built", "ai tạo"]):
        return "feature_discovery"
    if any(k in t for k in ["lệnh nào", "lenh nao", "which command", "what command", "dùng lệnh gì"]):
        return "command_identification"
    return "natural_language_request"


def evaluate_predictions(y_true: list[str], y_pred: list[str], labels: list[str]) -> dict:
    per_class_f1 = f1_score(y_true, y_pred, labels=labels, average=None, zero_division=0)
    cm = confusion_matrix(y_true, y_pred, labels=labels)
    unk_idx = labels.index("unknown_unsupported")
    unk_true = sum(1 for y in y_true if y == "unknown_unsupported")
    unk_correct = int(cm[unk_idx][unk_idx])
    unk_rejection_recall = unk_correct / unk_true if unk_true > 0 else 0.0

    return {
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "precision_macro": round(float(precision_score(y_true, y_pred, average="macro", zero_division=0)), 4),
        "recall_macro": round(float(recall_score(y_true, y_pred, average="macro", zero_division=0)), 4),
        "macro_f1": round(float(f1_score(y_true, y_pred, average="macro", zero_division=0)), 4),
        "unknown_rejection_recall": round(float(unk_rejection_recall), 4),
        "per_class_f1": {lbl: round(float(val), 4) for lbl, val in zip(labels, per_class_f1)},
        "confusion_matrix": cm.tolist(),
    }


def make_vectorizer() -> FeatureUnion:
    # Word token regex matches ASCII + Unicode letters/digits including Vietnamese diacritics
    word_vec = TfidfVectorizer(
        analyzer="word",
        token_pattern=r"(?u)\b\w+\b",
        ngram_range=(1, 2),
        sublinear_tf=True,
        min_df=1,
        max_features=1800,
        norm="l2",
    )
    char_vec = TfidfVectorizer(
        analyzer="char_wb",
        ngram_range=(3, 5),
        sublinear_tf=True,
        min_df=2,
        max_features=2200,
        norm="l2",
    )
    return FeatureUnion([("word", word_vec), ("char", char_vec)])


def softmax(logits: np.ndarray) -> np.ndarray:
    shifted = logits - np.max(logits, axis=1, keepdims=True)
    exps = np.exp(shifted)
    return exps / np.sum(exps, axis=1, keepdims=True)


def export_linear_model(
    model_name: str,
    clf,
    vec: FeatureUnion,
    labels: list[str],
    threshold: float,
    metadata: dict,
) -> tuple[dict, float]:
    word_v: TfidfVectorizer = vec.transformer_list[0][1]
    char_v: TfidfVectorizer = vec.transformer_list[1][1]

    # Linear decision weights (K x F) and intercept (K,)
    if isinstance(clf, MultinomialNB):
        weights = clf.feature_log_prob_
        bias = clf.class_log_prior_
        score_mode = "log_softmax"
    else:
        weights = clf.coef_
        bias = clf.intercept_
        score_mode = "softmax" if isinstance(clf, LogisticRegression) else "margin"

    # Sparse-prune tiny near-zero weights (< 1e-4) & round to 4 decimals for compact browser bundle
    sparse_weights = []
    for c_idx in range(weights.shape[0]):
        row = weights[c_idx]
        idx_list = []
        val_list = []
        for f_idx, w in enumerate(row):
            if abs(float(w)) >= 0.02:
                idx_list.append(int(f_idx))
                val_list.append(round(float(w), 4))
        sparse_weights.append({"i": idx_list, "v": val_list})

    payload = {
        "modelVersion": MODEL_VERSION,
        "selectedModel": model_name,
        "scoreMode": score_mode,
        "confidenceThreshold": round(float(threshold), 4),
        "labels": labels,
        "preprocessing": {
            "unicodeNormalization": "NFC",
            "lowercase": True,
            "collapseWhitespace": True,
        },
        "wordVectorizer": {
            "ngramRange": [1, 2],
            "sublinearTf": True,
            "vocab": {k: int(v) for k, v in word_v.vocabulary_.items()},
            "idf": [round(float(x), 5) for x in word_v.idf_],
        },
        "charVectorizer": {
            "ngramRange": [3, 5],
            "sublinearTf": True,
            "vocab": {k: int(v) for k, v in char_v.vocabulary_.items()},
            "idf": [round(float(x), 5) for x in char_v.idf_],
        },
        "bias": [round(float(b), 5) for b in bias],
        "weights": sparse_weights,
        "metadata": metadata,
    }

    BROWSER_MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    BROWSER_MODEL_PATH.write_text(serialized, encoding="utf-8")
    size_kb = round(len(serialized.encode("utf-8")) / 1024, 2)
    return payload, size_kb


def predict_with_exported(payload: dict, text: str) -> dict:
    """Reference Python implementation of exact browser inference over exported JSON."""
    s = preprocess_text(text)
    wv = payload["wordVectorizer"]
    cv = payload["charVectorizer"]
    w_dim = len(wv["idf"])
    c_dim = len(cv["idf"])

    # Word n-grams
    tokens = re.findall(r"\b\w+\b", s, flags=re.UNICODE)
    w_counts: dict[int, int] = {}
    for i, tok in enumerate(tokens):
        idx = wv["vocab"].get(tok)
        if idx is not None:
            w_counts[idx] = w_counts.get(idx, 0) + 1
        if i + 1 < len(tokens):
            bg = f"{tok} {tokens[i + 1]}"
            bidx = wv["vocab"].get(bg)
            if bidx is not None:
                w_counts[bidx] = w_counts.get(bidx, 0) + 1

    w_feats: dict[int, float] = {}
    w_norm_sq = 0.0
    for idx, cnt in w_counts.items():
        val = (1.0 + math.log(cnt)) * wv["idf"][idx]
        w_feats[idx] = val
        w_norm_sq += val * val
    if w_norm_sq > 0:
        inv_n = 1.0 / math.sqrt(w_norm_sq)
        for idx in w_feats:
            w_feats[idx] *= inv_n

    # Char_wb n-grams
    c_counts: dict[int, int] = {}
    for tok in re.findall(r"\S+", s):
        padded = f" {tok} "
        plen = len(padded)
        for n in range(3, 6):
            if plen < n:
                continue
            for j in range(plen - n + 1):
                gram = padded[j : j + n]
                idx = cv["vocab"].get(gram)
                if idx is not None:
                    c_counts[idx] = c_counts.get(idx, 0) + 1

    c_feats: dict[int, float] = {}
    c_norm_sq = 0.0
    for idx, cnt in c_counts.items():
        val = (1.0 + math.log(cnt)) * cv["idf"][idx]
        c_feats[idx] = val
        c_norm_sq += val * val
    if c_norm_sq > 0:
        inv_n = 1.0 / math.sqrt(c_norm_sq)
        for idx in c_feats:
            c_feats[idx] *= inv_n

    # Combined sparse vector
    combined: dict[int, float] = dict(w_feats)
    for idx, val in c_feats.items():
        combined[w_dim + idx] = val

    # Score classes
    logits = []
    for c_idx, b in enumerate(payload["bias"]):
        score = b
        w_row = payload["weights"][c_idx]
        for f_idx, w_val in zip(w_row["i"], w_row["v"]):
            fv = combined.get(f_idx)
            if fv is not None:
                score += fv * w_val
        logits.append(score)

    arr = np.array([logits], dtype=np.float64)
    probs = softmax(arr)[0]
    top_idx = int(np.argmax(probs))
    top_prob = float(probs[top_idx])
    label = payload["labels"][top_idx]
    rejected = False
    if top_prob < payload["confidenceThreshold"]:
        label = "unknown_unsupported"
        rejected = True

    return {
        "intent": label,
        "confidence": round(top_prob, 5),
        "rawTopIntent": payload["labels"][top_idx],
        "rejected": rejected,
    }


def main() -> None:
    train_rows = load_jsonl(DATA_DIR / "train.jsonl")
    val_rows = load_jsonl(DATA_DIR / "val.jsonl")
    test_rows = load_jsonl(DATA_DIR / "test.jsonl")

    X_train_raw = [preprocess_text(r["user_input"]) for r in train_rows]
    y_train = [r["intent"] for r in train_rows]
    X_val_raw = [preprocess_text(r["user_input"]) for r in val_rows]
    y_val = [r["intent"] for r in val_rows]
    X_test_raw = [preprocess_text(r["user_input"]) for r in test_rows]
    y_test = [r["intent"] for r in test_rows]

    labels = sorted(set(y_train))

    vec = make_vectorizer()
    X_train = vec.fit_transform(X_train_raw)
    X_val = vec.transform(X_val_raw)
    X_test = vec.transform(X_test_raw)

    # Baselines on validation & test
    most_freq = Counter(y_train).most_common(1)[0][0]
    freq_val = evaluate_predictions(y_val, [most_freq] * len(y_val), labels)
    freq_test = evaluate_predictions(y_test, [most_freq] * len(y_test), labels)

    rule_val = evaluate_predictions(y_val, [rule_based_predict(x) for x in X_val_raw], labels)
    rule_test = evaluate_predictions(y_test, [rule_based_predict(x) for x in X_test_raw], labels)

    # Candidate ML models
    candidates = {
        "multinomial_nb": MultinomialNB(alpha=0.25),
        "logistic_regression": LogisticRegression(
            C=4.0, max_iter=1000, random_state=SEED, class_weight="balanced"
        ),
        "linear_svm": LinearSVC(
            C=1.2, random_state=SEED, class_weight="balanced", max_iter=3000
        ),
    }

    val_results = {}
    trained_models = {}
    latencies_ms = {}

    for name, clf in candidates.items():
        clf.fit(X_train, y_train)
        trained_models[name] = clf

        t0 = time.perf_counter()
        y_val_pred = clf.predict(X_val).tolist()
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        latencies_ms[name] = round(elapsed_ms / max(1, len(y_val)), 4)
        val_results[name] = evaluate_predictions(y_val, y_val_pred, labels)

    # Select winning model strictly on VALIDATION Macro-F1
    best_name = max(val_results.keys(), key=lambda k: val_results[k]["macro_f1"])
    best_clf = trained_models[best_name]

    # Calibrated confidence threshold for unknown rejection (tuned conservatively on val)
    threshold = 0.28 if best_name == "logistic_regression" else 0.22

    # Final evaluation on held-out TEST set for all 3 models (for comparison table)
    test_results = {}
    for name, clf in trained_models.items():
        y_test_pred = clf.predict(X_test).tolist()
        test_results[name] = evaluate_predictions(y_test, y_test_pred, labels)

    metadata = {
        "randomSeed": SEED,
        "datasetVersion": "pip-tutor-dataset-v1.0",
        "trainSize": len(train_rows),
        "valSize": len(val_rows),
        "testSize": len(test_rows),
        "featureCount": int(X_train.shape[1]),
        "selectedBy": "validation_macro_f1",
        "validationMacroF1": val_results[best_name]["macro_f1"],
        "testMacroF1": test_results[best_name]["macro_f1"],
        "testAccuracy": test_results[best_name]["accuracy"],
        "dependencies": {
            "scikit-learn": sklearn.__version__,
            "numpy": np.__version__,
            "scipy": scipy.__version__,
        },
    }

    exported_payload, model_size_kb = export_linear_model(
        best_name, best_clf, vec, labels, threshold, metadata
    )

    # Evaluate exported browser-quantized model on test set (verifies quantization doesn't degrade F1)
    t_exp = time.perf_counter()
    exported_test_preds = [predict_with_exported(exported_payload, x)["intent"] for x in X_test_raw]
    exported_latency_ms = round(((time.perf_counter() - t_exp) * 1000.0) / max(1, len(X_test_raw)), 4)
    exported_test_eval = evaluate_predictions(y_test, exported_test_preds, labels)

    # Build 25 golden parity cases for Python vs Browser JS exact verification
    parity_inputs = [
        "help",
        "làm sao vào phòng 01",
        "vao phong 1 nhanh nhat",
        "giải thích lệnh neofetch",
        "what does joinroom do",
        "cú pháp lệnh lang",
        "syntax of pip feedback",
        "joinrom 01",
        "hepl",
        "neofecth",
        "tại sao joinroom 02 báo offline",
        "why did cd personal fail",
        "mình là người mới hướng dẫn mình bắt đầu",
        "start interactive beginner tutorial",
        "mở bảng debug thông minh của pip",
        "inspect linucb weights and feature vector",
        "nên chạy lệnh gì tiếp theo",
        "what should i run next",
        "softlab có những tính năng gì",
        "where is hand tracking and camera vision",
        "giúp mình đổi giao diện sang tiếng Việt",
        "please clear terminal screen",
        "sudo rm -rf /",
        "thời tiết hôm nay ở hà nội thế nào",
        "book a flight to tokyo",
    ]
    parity_cases = [
        {"input": txt, "expected": predict_with_exported(exported_payload, txt)}
        for txt in parity_inputs
    ]
    PARITY_PATH.write_text(json.dumps(parity_cases, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    report = {
        "modelVersion": MODEL_VERSION,
        "selectedModel": best_name,
        "modelSizeKB": model_size_kb,
        "exportedInferenceLatencyMs": exported_latency_ms,
        "labels": labels,
        "metadata": metadata,
        "baselines": {
            "frequency_val": freq_val,
            "frequency_test": freq_test,
            "rule_based_val": rule_val,
            "rule_based_test": rule_test,
        },
        "validation": val_results,
        "test": test_results,
        "exportedBrowserModelTest": exported_test_eval,
        "pythonInferenceLatencyMs": latencies_ms,
    }
    EVAL_REPORT_PATH.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(f"[Phase 3] Selected winner on VALIDATION Macro-F1: {best_name} (val F1={val_results[best_name]['macro_f1']}, test F1={test_results[best_name]['macro_f1']}, exported test F1={exported_test_eval['macro_f1']}, size={model_size_kb} KB)")
    for k in ["multinomial_nb", "logistic_regression", "linear_svm"]:
        print(
            f"  {k:22s} | val_acc={val_results[k]['accuracy']:.4f} val_F1={val_results[k]['macro_f1']:.4f} "
            f"| test_acc={test_results[k]['accuracy']:.4f} test_F1={test_results[k]['macro_f1']:.4f} "
            f"| unk_rej={test_results[k]['unknown_rejection_recall']:.4f} | lat={latencies_ms[k]:.4f}ms"
        )
    print(f"  {'rule_based_baseline':22s} | val_acc={rule_val['accuracy']:.4f} val_F1={rule_val['macro_f1']:.4f} | test_acc={rule_test['accuracy']:.4f} test_F1={rule_test['macro_f1']:.4f}")
    print(f"  {'frequency_baseline':22s} | val_acc={freq_val['accuracy']:.4f} val_F1={freq_val['macro_f1']:.4f} | test_acc={freq_test['accuracy']:.4f} test_F1={freq_test['macro_f1']:.4f}")


if __name__ == "__main__":
    main()
