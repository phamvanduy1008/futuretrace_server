/**
 * FT-Admit v2: xác suất trúng tuyển (phương thức điểm thi THPT, thang 30).
 * =========================================================================
 * P(đỗ | điểm s) = tỷ lệ có trọng số các chương trình có điểm chuẩn năm trước tương tự mà điểm chuẩn năm sau
 * thay đổi không quá (s - điểm chuẩn năm gần nhất). Bảng tỷ lệ theo mức điểm (levels x offsets), bảng riêng cho mức sàn
 * và hệ số ổn định của từng trường do ml/train_admit_model.py tạo ra, kèm kết quả kiểm chứng (backtests).
 * Dữ liệu cũ hơn một mùa tuyển sinh: bất định tăng theo căn bậc hai số năm.
 * =========================================================================
 */
const fs = require('fs');
const path = require('path');

const MODEL_PATH = path.join(__dirname, '../data/ml/admit_model.json');
const round2 = (x) => Math.round(x * 100) / 100;

/** Nội suy tuyến tính trên lưới tăng dần cách đều, chặn ở hai đầu */
const interp = (x, xs, ys) => {
  const last = xs.length - 1;
  const pos = Math.min(last, Math.max(0, (x - xs[0]) / (xs[1] - xs[0])));
  const i = Math.min(last - 1, Math.floor(pos));
  return ys[i] + (pos - i) * (ys[i + 1] - ys[i]);
};

class AdmitModelService {
  constructor(modelPath = MODEL_PATH) {
    this.params = null;
    try {
      this.params = JSON.parse(fs.readFileSync(modelPath, 'utf-8'));
    } catch (err) {
      console.warn('[FT-Admit] Không đọc được admit_model.json, bỏ qua ước lượng xác suất trúng tuyển:', err.message);
    }
  }

  /** Hàm phân phối của mức thay đổi điểm chuẩn (điểm) với chương trình có điểm chuẩn gần nhất `cutoff` */
  changeCdf(cutoff, change, scale = 1) {
    const { floor, levels, offsets, table, floorRow } = this.params;
    if (cutoff <= floor) {
      // Mức sàn là bậc thang (đa số giữ nguyên): nội suy sẽ cho 14,9 điểm khoảng 47% dù chưa đủ sàn
      const i = offsets.findLastIndex(o => o <= change / scale + 1e-9);
      return i < 0 ? 0 : floorRow[i];
    }
    return interp(cutoff, levels, table.map(row => interp(change / scale, offsets, row)));
  }

  /** Dự báo điểm chuẩn năm tới: tâm là điểm chuẩn năm gần nhất, khoảng 80% (có thể lệch, sàn thì chỉ mở lên trên) */
  forecast(program, now = new Date()) {
    const history = (program.history?.length ? program.history : [{ year: program.year, cutoff: program.cutoff }])
      .filter(x => Number.isFinite(x.cutoff)).sort((a, b) => a.year - b.year);
    if (!this.params || !history.length) return null;
    const last = history[history.length - 1];
    // Điểm chuẩn năm Y công bố khoảng tháng 8
    const targetYear = Math.max(last.year + 1, now.getFullYear() + (now.getMonth() >= 7 ? 1 : 0));
    const atFloor = last.cutoff <= this.params.floor;
    const factor = atFloor ? 1 : this.params.schoolFactors[program.school_id] ?? 1;
    const scale = factor * Math.sqrt(targetYear - last.year);
    const quantile = (q) => {
      const steps = this.params.offsets;
      const hit = steps.find(o => this.changeCdf(last.cutoff, o * scale, scale) >= q);
      return (hit ?? steps[steps.length - 1]) * scale;
    };
    const clamp = (x) => round2(Math.min(30, Math.max(atFloor ? last.cutoff : this.params.floor, x)));
    return {
      targetYear, lastCutoff: last.cutoff, lastYear: last.year, scale,
      low: clamp(last.cutoff + quantile(0.1)), high: clamp(last.cutoff + quantile(0.9)), yearsOfHistory: history.length
    };
  }

  /** Xác suất trúng tuyển với điểm dự kiến `score` (gồm điểm ưu tiên nếu có) */
  probability(program, score, now = new Date()) {
    if (!program || score === null || score === undefined || score === '' || !Number.isFinite(Number(score))) return null;
    if (program.method && program.method !== 'THPT') return null; // mô hình chỉ học từ điểm thi THPT
    const fc = this.forecast(program, now);
    if (!fc) return null;
    const p = this.changeCdf(fc.lastCutoff, Number(score) - fc.lastCutoff, fc.scale);
    return {
      ...fc,
      score: Number(score),
      probability: Math.round(Math.min(0.99, Math.max(0.01, p)) * 100),
      calibrated: !!this.params.calibrated,
      seriesUsed: this.params.seriesUsed,
      floorScore: !!program.is_floor_score,
      model: this.params.version
    };
  }
}

const admitModelService = new AdmitModelService();
module.exports = admitModelService;
module.exports.AdmitModelService = AdmitModelService;
