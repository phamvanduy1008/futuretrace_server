/**
 * Intent Profile đi xuyên suốt luồng mô phỏng: Fact Sheet đúng ngành đích + so sánh ngành hiện tại,
 * không đưa điểm chuẩn cho người không xét tuyển, prompt có câu "hệ thống hiểu" và quy tắc chặn "điểm thi",
 * bước kiểm tra căn cứ loại câu bịa điểm của người dùng. Không gọi AI.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');

const quiet = console.log;
console.log = () => {};
const runner = require('../services/simulationRunner');
const { verifySimulation, verifyDataText, collectAllowed } = require('../services/groundingService');
const premiumTask = require('../services/prompts/premiumTask');
const { extractHolisticStudentContext } = require('../services/geminiService');
console.log = quiet;

const base = { academicPerformance: 3, personalFinance: 2, stress: 4, risk: 2 };
const kinds = (prep) => prep.factSheet.facts.map(f => f.kind);

test('câu gốc "năm 3 IT nhảy qua Kte": không có điểm chuẩn, số liệu là ngành Kinh tế, có số liệu ngành hiện tại để so sánh', () => {
  const prep = runner.prepare({ ...base, decision: 'Em đang học năm 3 IT xong muốn nhảy qua Kte' });
  const k = kinds(prep);
  assert.ok(!k.includes('cutoff') && !k.includes('cutoff_stats') && !k.includes('admission_probability'), k.join(','));
  const salary = prep.factSheet.facts.find(f => f.kind === 'salary_fresher' || f.kind === 'salary_all');
  assert.ok(salary, 'phải có lương ngành đích');
  assert.doesNotMatch(salary.label, /IT|Phần mềm/i, salary.label);
  assert.ok(k.includes('compare_salary_all'), 'phải có lương ngành hiện tại để so sánh');
  assert.match(prep.factSheet.facts.find(f => f.kind === 'compare_salary_all').label, /ngành hiện tại.*Công nghệ thông tin/);
  assert.equal(prep.student.stage, 'CHUYEN_NGANH_SONG_BANG');
});

test('prompt (model riêng, Gemini dự phòng, Premium) có câu "hệ thống hiểu", ngành đích và quy tắc chặn điểm thi', () => {
  const input = { ...base, decision: 'Em đang học năm 3 IT xong muốn nhảy qua Kte' };
  const prep = runner.prepare(input);
  const premiumBase = premiumTask.buildBase({ input, student: extractHolisticStudentContext(input), scenario: { title: 'x', description: 'y' } });
  for (const p of [prep.prompt, prep.sections.overview, prep.sections.Risk, premiumBase]) {
    assert.match(p, /Hệ thống hiểu: Hệ thống hiểu em đang là sinh viên năm 3 ngành Công nghệ thông tin, đang cân nhắc chuyển sang ngành Kinh tế/);
    assert.match(p, /Ngành hiện tại: Công nghệ thông tin \| Ngành đích \/ đang cân nhắc: Kinh tế/);
    assert.match(p, /KHÔNG cung cấp điểm thi/);
    assert.match(p, /quyết định CHUYỂN từ ngành Công nghệ thông tin sang ngành Kinh tế/);
  }
  assert.match(prep.sectionSystem, /không có dòng "Điểm thi dự kiến" thì tuyệt đối không nhắc điểm thi/i);
  assert.match(prep.system, /không có dòng "Điểm thi dự kiến" thì tuyệt đối không nhắc điểm thi/i);
});

test('học sinh lớp 12 vẫn nhận điểm chuẩn; có điểm trên form thì không bị cấm nhắc điểm', () => {
  const prep = runner.prepare({ ...base, decision: 'Em học lớp 12, muốn thi ngành Kế toán', expectedScore: 24 });
  assert.ok(kinds(prep).some(k => k === 'cutoff' || k === 'cutoff_stats'));
  assert.doesNotMatch(prep.sections.overview, /KHÔNG cung cấp điểm thi/);
});

test('giai đoạn chưa rõ: prompt dặn không khẳng định giai đoạn, kết quả có câu nói rõ giả định', () => {
  const prep = runner.prepare({ ...base, decision: 'Em muốn học tài chính ngân hàng' });
  assert.match(prep.sections.overview, /Giai đoạn học CHƯA RÕ/);
  assert.match(prep.sections.overview, /Giai đoạn: Chưa rõ giai đoạn học/);
  assert.match(runner.factsPayload(prep).understanding, /chưa rõ/);
});

test('chuyển ngành nhưng chưa nói ngành đích: không lấy số liệu ngành đang học làm như ngành đích', () => {
  const prep = runner.prepare({ ...base, decision: 'Em học năm 3 ngành CNTT, muốn chuyển ngành mà chưa biết sang ngành gì' });
  assert.ok(!kinds(prep).includes('salary_all'), kinds(prep).join(','));
  assert.match(prep.sections.overview, /CHƯA nói ngành đích/);
});

test('phân vân giữa hai ngành: có số liệu của cả hai để so sánh', () => {
  const prep = runner.prepare({ ...base, decision: 'Em lớp 12 phân vân giữa CNTT và Marketing' });
  assert.ok(kinds(prep).includes('salary_all'));
  assert.ok(kinds(prep).includes('compare_salary_all'));
  assert.match(prep.sections.overview, /PHÂN VÂN giữa ngành/);
});

test('kiểm tra căn cứ: không có điểm thì loại câu khẳng định điểm của người dùng (kể cả không có số), giữ lời khuyên chung', () => {
  const input = { decision: 'Em đang học năm 3 IT xong muốn nhảy qua Kte' };
  const result = {
    summary: 'Với điểm thi 27 của em, em có hồ sơ thi đại học rất tốt. Em nên tận dụng nền tảng lập trình khi chuyển sang Kinh tế.',
    timeline: { start: 'Điểm của em khá cao nên dễ chuyển. Tìm hiểu điều kiện chuyển ngành tại phòng đào tạo.', sixMonths: '', oneYear: '', threeYears: '' },
    scenarios: [{ description: 'Em đạt 27 điểm nên thuận lợi. Học bù các môn nền tảng kinh tế.', deepAnalysis: { swot: [], sprint90: [] } }]
  };
  const g = verifySimulation(result, { facts: [], quant: null, input });
  assert.doesNotMatch(JSON.stringify(result), /điểm thi 27|hồ sơ thi đại học|Điểm của em|đạt 27 điểm/);
  assert.match(result.summary, /tận dụng nền tảng lập trình/);
  assert.match(result.timeline.start, /phòng đào tạo/);
  assert.equal(g.removed.length, 3);
  // Lộ trình (verifyDataText) cũng chặn
  const allowed = collectAllowed({ facts: [], quant: null, input });
  assert.equal(verifyDataText('Với điểm thi của em thì yên tâm. Ôn lại kiến thức kinh tế vi mô.', allowed).text, 'Ôn lại kiến thức kinh tế vi mô.');
});

test('kiểm tra căn cứ: có điểm (form hoặc câu mô tả) thì không chặn câu nói về điểm của người dùng', () => {
  const r1 = { summary: 'Với 25 điểm của em, khả năng đỗ khá cao.', timeline: {}, scenarios: [] };
  verifySimulation(r1, { facts: [], quant: null, input: { decision: 'Em lớp 12 muốn học dược', expectedScore: 25 } });
  assert.match(r1.summary, /25 điểm của em/);
  const r2 = { summary: 'Điểm của em là lợi thế lớn.', timeline: {}, scenarios: [] };
  verifySimulation(r2, { facts: [], quant: null, input: { decision: 'Em lớp 12 được 25 điểm muốn học dược' } });
  assert.match(r2.summary, /Điểm của em/);
});
