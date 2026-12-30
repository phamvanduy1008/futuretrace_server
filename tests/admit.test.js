/** Test FT-Admit v2: xác suất trúng tuyển từ điểm chuẩn năm gần nhất */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const admit = require('../services/admitModelService');
const { AdmitModelService } = admit;

const NOW = new Date(2027, 0, 15); // sau mùa 2026, trước mùa 2027
const program = (cutoff, extra = {}) => ({ school_id: 'truong-moi', method: 'THPT', history: [{ year: 2026, cutoff }], ...extra });
const p = (cutoff, score, extra) => admit.probability(program(cutoff, extra), score, NOW).probability;

test('điểm cao hơn thì xác suất không giảm; luôn trong 1-99%', () => {
  for (const cutoff of [15, 16, 20.25, 24, 28.5]) {
    let prev = 0;
    for (let s = 10; s <= 30; s += 0.25) {
      const v = p(cutoff, s);
      assert.ok(v >= prev && v >= 1 && v <= 99, `${cutoff} ${s} ${v}`);
      prev = v;
    }
  }
});

test('bằng điểm chuẩn năm trước là khoảng 50/50; hơn 3 điểm thì cao, kém 3 điểm thì thấp', () => {
  assert.ok(Math.abs(p(23, 23) - 50) <= 8);
  assert.ok(p(23, 26) >= 85);
  assert.ok(p(23, 20) <= 15);
});

test('chương trình ở mức sàn: dưới sàn gần như không đỗ, từ mức sàn trở lên khả năng cao', () => {
  // Khoảng 1-2% ngành ở mức sàn từng hạ xuống dưới 15 trong 2021-2025
  assert.ok(p(15, 14.5) <= 3);
  assert.ok(p(15, 14.9) <= 3);
  assert.ok(p(15, 15) >= 70);
});

test('dữ liệu cũ hơn một mùa thì khoảng dự báo rộng hơn', () => {
  const fresh = admit.forecast(program(23), NOW);
  const old = admit.forecast({ ...program(23), history: [{ year: 2024, cutoff: 23 }] }, NOW);
  assert.equal(old.targetYear, 2027);
  assert.ok(old.high - old.low > fresh.high - fresh.low);
  assert.ok(fresh.low < 23 && fresh.high > 23 && fresh.high <= 30);
});

test('trường ổn định hơn thì khoảng hẹp hơn', () => {
  const [stable] = Object.entries(admit.params.schoolFactors).sort((a, b) => a[1] - b[1])[0];
  const w = (id) => { const f = admit.forecast(program(24, { school_id: id }), NOW); return f.high - f.low; };
  assert.ok(w(stable) < w('truong-moi'));
});

test('không có điểm, phương thức khác THPT hoặc thiếu file mô hình: không đưa ra xác suất', () => {
  assert.equal(admit.probability(program(23), null, NOW), null);
  assert.equal(admit.probability(program(23), '', NOW), null);
  assert.equal(admit.probability(program(23, { method: 'DGNL' }), 25, NOW), null);
  const warn = console.warn;
  console.warn = () => {};
  const broken = new AdmitModelService('khong-ton-tai.json');
  console.warn = warn;
  assert.equal(broken.probability(program(23), 25, NOW), null);
});

test('kết quả kiểm chứng đi kèm mô hình: tốt hơn quy tắc "đủ điểm chuẩn năm trước là đỗ" ở cả hai phép thử', () => {
  assert.equal(admit.params.backtests.length, 2);
  for (const b of admit.params.backtests) assert.ok(b.v2.brier < b.lastYearRule.brier, b.name);
});
