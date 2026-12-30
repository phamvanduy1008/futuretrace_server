"""
Huấn luyện và kiểm chứng FT-Admit v2: xác suất trúng tuyển theo điểm thi THPT (thang 30).

Ý tưởng: trong các chương trình có điểm chuẩn năm trước gần bằng chương trình đang xét, bao nhiêu phần trăm có
điểm chuẩn năm sau không cao hơn điểm của thí sinh? (phân phối thực nghiệm có trọng số, không giả định phân phối chuẩn)
  - Trọng số Gauss theo mức điểm chuẩn năm trước (LEVEL_BANDWIDTH điểm).
  - Trên mức sàn: đưa trung vị thay đổi về 0. Mức tăng/giảm chung của một năm không lặp lại ở năm khác, học nó làm sai hơn.
  - Đúng mức sàn (<= 15): dùng riêng nhóm chương trình ở mức sàn, vì đa số giữ nguyên.
  - Hệ số ổn định của từng trường: co về 1 khi trường có ít chương trình (SCHOOL_PRIOR).

Dữ liệu: các cặp năm liên tiếp 2021 -> 2026. Điểm 2021-2024 lấy từ thông báo của chính các trường
(data_sources/cutoffs/chinh_thuc_2021_2024.csv, data_sources/official_cutoffs), thiếu thì lấy VietNamNet (vietnamnet_2021_2024.csv).
10 trường bổ sung nằm ở z_truong_bo_sung_2021_2026.csv.

Kiểm chứng:
  1. Dự báo năm sau: với mỗi năm mục tiêu 2023-2026, chỉ học từ các năm trước đó, như khi dùng thật.
  2. Trường chưa từng thấy: kiểm định chéo theo trường trên cặp 2025 -> 2026.
So với v1 (phân phối chuẩn theo nhóm ngành) và quy tắc "đỗ nếu điểm >= điểm chuẩn năm trước".

Chạy: python -I ml/train_admit_model.py     (khoảng 1 phút, không cần GPU) -> data/ml/admit_model.json
"""
import datetime as dt
import json
import pathlib
import sys

import numpy as np
import pandas as pd
from scipy.stats import norm

sys.stdout.reconfigure(encoding="utf-8")
SERVER = pathlib.Path(__file__).resolve().parents[1]
OFFICIAL = SERVER.parent / "data_sources" / "official_cutoffs"
OUT = SERVER / "data" / "ml" / "admit_model.json"

FLOOR = 15.0
LEVEL_BANDWIDTH = 2.5
SMOOTHING = 0.3
SCHOOL_PRIOR = 30
FACTOR_RANGE = (0.4, 1.6)
CLIP = 4.0                                      # bước nhảy lớn không kéo lệch hệ số trường
LEVELS = np.arange(15.5, 30.01, 0.5)
OFFSETS = np.arange(-8, 8.01, 0.25)
EVAL_OFFSETS = np.arange(-3, 3.01, 0.5)         # thí sinh giả định: điểm chuẩn năm trước -3 .. +3
OFFICIAL_SCHOOLS = {"BKA": "dai-hoc-bach-khoa-ha-noi", "QSC": "dai-hoc-cong-nghe-thong-tin-dai-hoc-quoc-gia-tp-hcm"}      # Kinh tế Quốc dân (KHA) đã nằm trong programs.json


def load_pairs():
    """Mỗi chương trình (trường, mã, phương thức) cho các cặp năm liên tiếp"""
    programs = json.loads((SERVER / "data/knowledge/programs.json").read_text(encoding="utf-8"))
    seen, rows = set(), []
    for p in programs:
        key = (p["school_id"], p["program_code"], p["method"])
        if key in seen or p["method"] != "THPT":
            continue
        seen.add(key)
        h = {x["year"]: x["cutoff"] for x in p.get("history", [])}
        rows += [(p["school_id"], (p["major_code"] or "na")[:3], y, h[y], h[y + 1]) for y in h if y + 1 in h]
    return pd.DataFrame(rows, columns=["school", "group", "year", "prev", "next"]).assign(change=lambda d: d.next - d.prev)


def load_official():
    d = pd.concat([pd.read_csv(OFFICIAL / f"{u}.csv", dtype={"major_code": str}).assign(school=u) for u in OFFICIAL_SCHOOLS])
    d = d[(d.method == "thpt") & (d.scale == 30)].groupby(["school", "major_code", "year"]).score.min().reset_index()
    m = d.merge(d.assign(year=d.year - 1), on=["school", "major_code", "year"], suffixes=("", "_next"))
    return pd.DataFrame({"school": m.school, "group": m.major_code.str[:3], "year": m.year, "prev": m.score, "next": m.score_next,
                         "change": m.score_next - m.score})


class Model:
    def __init__(self, train):
        prev, change = train.prev.values, train.change.values
        up = prev > FLOOR
        self.floor = np.array([(change[~up] <= o + 1e-9).mean() for o in OFFSETS])
        self.table, self.spread = [], []
        order = np.argsort(change)
        for level in LEVELS:
            w = np.exp(-0.5 * ((prev - level) / LEVEL_BANDWIDTH) ** 2) * up
            w /= w.sum()
            centered = change - change[order][np.searchsorted(np.cumsum(w[order]), 0.5)]
            self.table.append([(w * norm.cdf((o + 0.05 - centered) / SMOOTHING)).sum() for o in OFFSETS])
            self.spread.append((w * np.minimum(np.abs(centered), CLIP)).sum())
        self.table, self.spread = np.array(self.table), np.array(self.spread)

    def factor(self, history):
        """> 1: trường biến động hơn mặt bằng; < 1: ổn định hơn"""
        h = history[history.prev > FLOOR]
        if h.empty:
            return 1.0
        ratio = np.minimum(h.change.abs(), CLIP) / np.interp(h.prev, LEVELS, self.spread)
        return float(np.clip((SCHOOL_PRIOR + ratio.sum()) / (SCHOOL_PRIOR + len(h)), *FACTOR_RANGE))

    def prob(self, prev, offset, factor=1.0):
        if prev <= FLOOR:
            i = np.searchsorted(OFFSETS, offset + 1e-9, side="right") - 1     # bậc thang, không nội suy qua mức sàn
            return self.floor[i] if i >= 0 else 0.0
        row = np.array([np.interp(offset / factor, OFFSETS, r) for r in self.table])
        return np.interp(prev, LEVELS, row)

    def predict(self, rows, factor=1.0):
        return np.array([[self.prob(p, o, factor) for p in rows.prev] for o in EVAL_OFFSETS])


def predict_v1(train, rows):
    mad = lambda r: 1.4826 * np.median(np.abs(r - np.median(r)))
    overall = max(0.5, mad(train.change.values))
    sigma = {}
    for g, r in train.groupby("group").change:
        if len(r) >= 5:
            k = len(r) / (len(r) + 20)
            sigma[g] = k * mad(r.values) + (1 - k) * overall
    s = np.maximum(0.5, rows.group.map(sigma).fillna(overall).values)
    return np.array([norm.cdf(o / s) for o in EVAL_OFFSETS])


def metrics(p, y):
    p = np.clip(p, 0.01, 0.99)
    b = np.minimum((p * 10).astype(int), 9)
    bins = [{"predicted": round(float(p[b == i].mean()) * 100), "observed": round(float(y[b == i].mean()) * 100), "n": int((b == i).sum())}
            for i in range(10) if (b == i).any()]
    gap = sum((b == i).mean() * abs(p[b == i].mean() - y[b == i].mean()) for i in range(10) if (b == i).any())
    return {"brier": round(float(((p - y) ** 2).mean()), 4), "calibrationErrorPercent": round(float(gap) * 100, 1)}, bins


def compare(name, n, y, v2, v1):
    step = np.repeat((EVAL_OFFSETS >= 0).astype(float)[:, None], y.shape[1], axis=1)
    m2, bins = metrics(v2, y)
    return {"name": name, "programs": n, "v2": m2, "v1": metrics(v1, y)[0], "lastYearRule": metrics(step, y)[0], "calibration": bins}


def outcomes(rows):
    return np.array([(o + 1e-9 >= rows.change).astype(float) for o in EVAL_OFFSETS])


def main():
    pairs, official = load_pairs(), load_official()

    pairs = pd.concat([pairs, official[official.year < 2025].assign(school=lambda d: d.school.map(OFFICIAL_SCHOOLS))], ignore_index=True)

    # 1. Dự báo năm sau: chỉ học từ quá khứ, kể cả hệ số trường
    parts, by_year = [], []
    for target in range(2023, int(pairs.year.max()) + 2):
        past, test = pairs[pairs.year < target - 1], pairs[pairs.year == target - 1]
        model = Model(past)
        v2 = np.hstack([model.predict(g, model.factor(past[past.school == s])) for s, g in test.groupby("school")])
        ordered = pd.concat([g for _, g in test.groupby("school")])
        parts.append((outcomes(ordered), v2, predict_v1(past, ordered)))
        r = compare(str(target), len(ordered), *parts[-1])
        by_year.append({"targetYear": target, "trainedOn": len(past), "programs": len(ordered), "schools": int(ordered.school.nunique()),
                        **{k: r[k] for k in ("v2", "v1", "lastYearRule")}})
    forward = compare("Dự báo năm sau, chỉ học từ quá khứ (2023-2026)", sum(p[0].shape[1] for p in parts), *[np.hstack(x) for x in zip(*parts)])
    forward["byYear"] = by_year

    # 2. Kiểm định chéo theo trường (chia ngẫu nhiên cố định các trường thành 5 phần)
    schools = np.random.default_rng(42).permutation(np.sort(pairs.school.unique()))
    fold = pairs.school.map({s: i % 5 for i, s in enumerate(schools)}).values
    parts, latest = [], (pairs.year == pairs.year.max()).values
    for k in range(5):
        train, test = pairs[fold != k], pairs[(fold == k) & latest]
        parts.append((outcomes(test), Model(train).predict(test), predict_v1(train, test)))
    cv = compare("Trường chưa từng thấy (2025 -> 2026)", int(latest.sum()), *[np.hstack(x) for x in zip(*parts)])
    cv["schools"] = int(pairs[latest].school.nunique())

    final = Model(pairs)
    factors = {s: round(final.factor(r), 2) for s, r in pairs.groupby("school")}
    out = {
        "version": "ft-admit-2", "trainedAt": dt.date.today().isoformat(), "calibrated": True, "seriesUsed": len(pairs),
        "years": sorted({int(y) for y in pairs.year} | {int(y) + 1 for y in pairs.year}), "floor": FLOOR,
        "levels": LEVELS.tolist(), "offsets": OFFSETS.tolist(),
        "table": np.round(final.table, 4).tolist(), "floorRow": np.round(final.floor, 4).tolist(), "schoolFactors": factors,
        "backtests": [forward, cv],
        "note": f"Điểm chuẩn trước 2025 mới có ở {pairs[pairs.year < 2025].school.nunique()} trường. Mức tăng hay giảm chung của cả mùa tuyển sinh không đoán trước được, nên kết quả chỉ để tham khảo.",
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    for b in out["backtests"]:
        print(json.dumps(b, ensure_ascii=False))
    print(pairs.groupby("year").school.agg(["size", "nunique"]).to_string())
    print("hệ số trường: thấp nhất, trung vị, cao nhất =", np.quantile(list(factors.values()), [0, .5, 1]).tolist(), "| kích thước", OUT.stat().st_size)


if __name__ == "__main__":
    main()
