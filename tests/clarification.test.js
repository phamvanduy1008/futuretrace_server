/**
 * Câu hỏi "Làm rõ thông tin": theo giai đoạn học + ngành đích, không bắt nhầm từ khóa.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');

const quiet = console.log;
console.log = () => {};
const { analyzeInputReadiness } = require('../services/geminiService');
const { majorNames, detectDomains } = require('../services/clarificationService');
console.log = quiet;

const ask = async (decision) => analyzeInputReadiness({ decision });
const text = (r) => JSON.stringify(r.questions);

test('sinh viên chuyển ngành đã rõ ngành đích: chỉ hỏi 1 câu có giá trị (cách chuyển), dùng đúng tên ngành đích, xưng "em"', async () => {
  const r = await ask('Em là sinh viên năm 2 ngành Quản trị - Luật, đang muốn chuyển sang ngành Quản trị văn phòng. Em muốn sau này có thu nhập cao.');
  assert.equal(r.status, 'needs_clarification');
  assert.equal(r.questions.length, 1);
  assert.match(r.questions[0].question, /^Em định chuyển sang ngành Quản trị văn phòng theo cách nào/);
  assert.doesNotMatch(text(r), /\bbạn\b|khối Kinh tế|Fintech|MNCs/);
});

test('câu gốc "năm 3 IT nhảy qua Kte": hiểu đúng, hỏi cách chuyển sang Kinh tế, không hỏi điểm thi', async () => {
  const r = await ask('Em đang học năm 3 IT xong muốn nhảy qua Kte');
  assert.ok(r.questions.length <= 2);
  assert.match(text(r), /Kinh tế/);
  assert.doesNotMatch(text(r), /Điểm thi|điểm/);
  assert.match(r.understanding, /năm 3.*Công nghệ thông tin.*Kinh tế/);
});

test('đã có đủ thông tin thì không hỏi gì; đã trả lời làm rõ thì không hỏi lại', async () => {
  assert.equal((await ask('Em là sinh viên năm 2 ngành Kế toán ở Đại học Kinh Tế - Đại học Đà Nẵng, muốn biết tương lai ngành này ra sao.')).status, 'ready');
  assert.equal((await ask('Em muốn học tài chính ngân hàng\n\n[THÔNG TIN BỔ SUNG TỪ NGƯỜI DÙNG]\n- Em đang ở giai đoạn nào?: Học sinh lớp 12')).status, 'ready');
});

test('chuyển ngành nhưng chưa nói ngành đích: hỏi ngành đích; viết tắt mơ hồ "KT": hỏi lại thay vì đoán', async () => {
  assert.match(text(await ask('Em năm 3 muốn chuyển ngành')), /chuyển sang nhóm ngành nào/);
  const r = await ask('em muon hoc nganh KT');
  assert.match(text(r), /giai đoạn/);
  assert.match(text(r), /KT.*ngành nào.*Kinh tế.*Kế toán.*Kỹ thuật/);
});

test('điểm đã nhập trên form thì lớp 12 không bị hỏi lại điểm', async () => {
  const r = await analyzeInputReadiness({ decision: 'Em lớp 12 muốn thi ngành CNTT', expectedScore: 24 });
  assert.equal(r.status, 'ready');
});

test('ngành đích là phần sau "chuyển sang", không phải ngành đang học', () => {
  const t = 'Em học ngành Ngôn ngữ Anh nhưng muốn chuyển sang Logistics';
  assert.deepEqual(majorNames(t), { current: 'Ngôn ngữ Anh', target: 'Logistics' });
  assert.equal(detectDomains(t).target.key, 'business');
  assert.equal(detectDomains(t).current.key, 'language');
});

test('"tài chính", "hai", "lại" không bị nhận là CNTT; "quản trị văn phòng" không phải Kinh doanh', () => {
  assert.equal(detectDomains('Em muốn học tài chính, hai năm nữa lại thi').target.key, 'business');
  assert.equal(detectDomains('Em muốn học quản trị văn phòng').target.key, 'office_admin');
  assert.equal(detectDomains('Em muốn học quản trị khách sạn').target.key, 'hospitality');
  assert.equal(detectDomains('Em muốn học AI').target.key, 'it');
});

test('không rõ giai đoạn thì hỏi giai đoạn; tên ngành "ngân hàng" không bị coi là tên trường', async () => {
  const r = await ask('Em muốn học tài chính ngân hàng');
  assert.equal(r.status, 'needs_clarification');
  assert.match(r.questions[0].question, /giai đoạn/);
});

test('lớp 12 có ngành + điểm: đủ thông tin; lớp 12 chưa có điểm: hỏi điểm dự kiến', async () => {
  assert.equal((await ask('Em lớp 12 muốn thi Đại học Bách khoa Hà Nội ngành Kỹ thuật điện, điểm dự kiến 25')).status, 'ready');
  const r = await ask('Em lớp 12 muốn thi ngành CNTT');
  assert.equal(r.questions.length, 1);
  assert.match(text(r), /Điểm thi tốt nghiệp THPT em dự kiến/);
});

test('mọi câu hỏi có 2-4 lựa chọn, tối đa 2 câu, xưng "em"', async () => {
  for (const d of ['Em muốn học y', 'Em lớp 11 thích vẽ', 'Em đi làm 2 năm muốn chuyển sang lập trình', 'Em muốn du học Úc', 'Em là sinh viên năm 3 ngành Kế toán', 'em muon hoc nganh KT', 'muốn chuyển ngành']) {
    const r = await ask(d);
    assert.ok(r.questions.length <= 2, d);
    assert.doesNotMatch(text(r), /\bbạn\b/i, d);
    for (const q of r.questions) assert.ok(q.options.length >= 2 && q.options.length <= 4, `${d}: ${q.question}`);
  }
});
