/**
 * Bộ kiểm thử bằng CÂU NÓI THẬT cho Intent Profile (services/intentProfile.js).
 *
 * Câu được viết như người dùng gõ thật: viết tắt (IT, Kte, QTKD), không dấu, nói tắt ("nhảy qua", "qua"),
 * thiếu thông tin. Mỗi câu ghi sẵn đáp án mong đợi; thêm câu mới vào CASES mỗi khi phát hiện câu bị hiểu sai
 * (vd từ phản hồi 👎 "not_my_situation").
 *
 * Trường kiểm (bỏ trống = không kiểm):
 *   stage    mã giai đoạn            known  giai đoạn đã rõ (false = phải hỏi)
 *   q        loại câu hỏi            cur/tgt  tên ngành hiển thị (khớp một phần, không phân biệt hoa thường)
 *   adm      cần dữ liệu tuyển sinh  miss   danh sách thông tin còn thiếu (đúng thứ tự)
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');

const quiet = console.log;
console.log = () => {};
const { buildIntent } = require('../services/intentProfile');
console.log = quiet;

const S = {
  T1011: 'THPT_CHON_TO_HOP', T12: 'THPT_ON_THI_DAI_HOC', Y12: 'DAI_HOC_DAI_CUONG', Y34: 'DAI_HOC_CHUYEN_NGANH_THUC_TAP',
  SW: 'CHUYEN_NGANH_SONG_BANG', WORK: 'CHUYEN_NGANH_DI_LAM', ABROAD: 'DU_HOC_QUOC_TE', MASTER: 'THAC_SI_NGHIEN_CUU', START: 'KHOI_NGHIEP_FREELANCE'
};

const CASES = [
  // ---- Câu gốc gây lỗi "27 điểm" và các biến thể chuyển ngành
  ['Em đang học năm 3 IT xong muốn nhảy qua Kte', { stage: S.SW, known: true, q: 'switch', cur: 'công nghệ thông tin', tgt: 'kinh tế', adm: false, miss: [] }],
  ['em sv nam 3 cntt muon qua kte', { stage: S.SW, q: 'switch', cur: 'công nghệ thông tin', tgt: 'kinh tế', adm: false }],
  ['năm 3 IT, tính nhảy sang marketing có ổn ko', { stage: S.SW, q: 'switch', cur: 'công nghệ thông tin', tgt: 'marketing' }],
  ['Em đang học năm 3 ngành CNTT, muốn chuyển sang ngành Kinh tế', { stage: S.SW, q: 'switch', cur: 'công nghệ thông tin', tgt: 'kinh tế', adm: false }],
  ['Năm 2 ngành Kế toán, em muốn bỏ kế toán để học marketing', { stage: S.SW, q: 'switch', cur: 'kế toán', tgt: 'marketing' }],
  ['Em học ngành Ngôn ngữ Anh nhưng muốn chuyển sang Logistics', { stage: S.SW, known: true, q: 'switch', cur: 'ngôn ngữ anh', tgt: 'logistics' }],
  ['Em là sinh viên năm 2 ngành Điều dưỡng, muốn chuyển sang ngành Tự động hóa.', { stage: S.SW, q: 'switch', cur: 'điều dưỡng', tgt: 'tự động hóa' }],
  ['sv năm nhất QTKD muốn chuyển qua CNTT', { stage: S.SW, q: 'switch', cur: 'quản trị kinh doanh', tgt: 'công nghệ thông tin' }],
  ['mình năm 4 rồi mà muốn đổi sang luật thì sao', { stage: S.SW, q: 'switch', tgt: 'luật' }],
  ['Em học năm 2 dược, muốn xoay qua kinh doanh quốc tế', { stage: S.SW, q: 'switch', cur: 'dược', tgt: 'kinh doanh quốc tế' }],
  ['sinh viên năm 3 kỹ thuật phần mềm muốn sang ngành tài chính ngân hàng', { stage: S.SW, q: 'switch', cur: 'kỹ thuật phần mềm', tgt: 'tài chính' }],
  ['Em là sinh viên năm 2 ngành CNTT, đang muốn chuyển sang ngành Quản lý văn hoá', { stage: S.SW, q: 'switch', cur: 'công nghệ thông tin' }],
  ['Em học kế toán năm 3, có nên qua học marketing không', { stage: S.SW, q: 'switch', cur: 'kế toán', tgt: 'marketing' }],
  ['em sv nam 2 nganh ngon ngu anh muon chuyen qua logistics', { stage: S.SW, q: 'switch', cur: 'ngôn ngữ anh', tgt: 'logistics' }],
  ['Em năm 3 muốn chuyển ngành', { stage: S.SW, q: 'switch', miss: ['target_major'] }],
  ['em muốn đổi ngành khác mà chưa biết ngành gì, đang năm 2', { stage: S.SW, q: 'switch', miss: ['target_major'] }],
  ['Em học song bằng CNTT và Kế toán được không', { stage: S.SW }],
  ['Em đang học văn bằng 2 ngành luật', { stage: S.SW }],

  // ---- Người đã đi làm
  ['Em đi làm 2 năm muốn chuyển sang lập trình', { stage: S.WORK, q: 'career_change', tgt: 'công nghệ thông tin', adm: false }],
  ['Tôi là sinh viên mới ra trường bằng xuất sắc, đang có công việc mức lương 20 triệu 1 tháng, muốn xoay qua phía bên ngân hàng.', { stage: S.WORK, q: 'career_change', tgt: 'ngân hàng', adm: false }],
  ['Em đã tốt nghiệp CNTT, đang đi làm lương 12 triệu, muốn chuyển qua ngành Marketing', { stage: S.WORK, q: 'career_change', tgt: 'marketing' }],
  ['đi làm kế toán 3 năm chán quá muốn nhảy qua IT', { stage: S.WORK, q: 'career_change', tgt: 'công nghệ thông tin' }],
  ['Mình 5 năm kinh nghiệm sale, muốn học thêm data', { stage: S.WORK }],
  ['Em vừa tốt nghiệp ngành luật, muốn chuyển sang ngân hàng', { stage: S.WORK, q: 'career_change', tgt: 'ngân hàng' }],
  ['Em đang đi làm nhân viên văn phòng, muốn nghỉ việc để học lại đại học ngành Dược', { stage: S.WORK, tgt: 'dược' }],
  ['Em muốn chuyển nghề sang thiết kế đồ họa', { stage: S.WORK, q: 'career_change', tgt: 'thiết kế đồ họa' }],

  // ---- Học sinh lớp 12
  ['Em học lớp 12, muốn thi ngành Kế toán', { stage: S.T12, q: 'choose_major', tgt: 'kế toán', adm: true }],
  ['Em lớp 12 muốn thi Đại học Bách khoa Hà Nội ngành Kỹ thuật điện, điểm dự kiến 25', { stage: S.T12, adm: true, miss: [] }],
  ['Em lớp 12 phân vân học Y khoa hay Dược', { stage: S.T12, q: 'compare', tgt: 'y khoa', adm: true }],
  ['Em lớp 12 phân vân giữa CNTT và QTKD', { stage: S.T12, q: 'compare', tgt: 'công nghệ thông tin' }],
  ['lop 12 em du kien duoc 24,5 diem muon hoc marketing', { stage: S.T12, tgt: 'marketing', adm: true }],
  ['Em 12 muốn xét học bạ ngành luật', { stage: S.T12, tgt: 'luật' }],
  ['em đang ôn thi đại học khối A, muốn vào ngành xây dựng', { stage: S.T12, tgt: 'xây dựng' }],
  ['Em lớp 12, nhà em kinh tế khó khăn, muốn học ngành Dược', { stage: S.T12, tgt: 'dược' }],
  ['Nhà em kinh tế không dư dả, em lớp 12 muốn học CNTT', { stage: S.T12, tgt: 'công nghệ thông tin' }],
  ['Em học lớp 12, muốn thi ngành Kinh tế quốc tế ở Đại học Kinh Tế.', { stage: S.T12, tgt: 'kinh tế quốc tế' }],
  ['Em là học sinh THPT muốn vào đại học ngành sư phạm toán', { stage: S.T12, tgt: 'sư phạm toán' }],
  ['Em lớp 12 chưa biết học ngành gì', { stage: S.T12, q: 'choose_major', miss: ['target_major'] }],
  ['Em sắp thi tốt nghiệp THPT, muốn học tiếng Nhật', { stage: S.T12, tgt: 'nhật' }],
  ['em thi đánh giá năng lực được 850, muốn vào ngành an toàn thông tin', { stage: S.T12, tgt: 'an toàn thông tin' }],

  // ---- Học sinh lớp 10-11
  ['Em lớp 11 thích vẽ', { stage: S.T1011, miss: ['target_major'] }],
  ['Em lớp 10 nên chọn tổ hợp nào để sau học CNTT', { stage: S.T1011, tgt: 'công nghệ thông tin' }],
  ['em hoc lop 11, thich kinh doanh, muon hoc QTKD', { stage: S.T1011, tgt: 'quản trị kinh doanh' }],

  // ---- Sinh viên hỏi về ngành đang học
  ['Em là sinh viên năm 2 ngành Kế toán ở Đại học Kinh Tế - Đại học Đà Nẵng, muốn biết tương lai ngành này ra sao.', { stage: S.Y12, q: 'future_of_major', cur: 'kế toán', tgt: 'kế toán' }],
  ['Em là sinh viên năm 2 ngành CNTT, chuyên ngành Thiết kế vi mạch.', { stage: S.Y12, cur: 'công nghệ thông tin' }],
  ['Em là sinh viên năm 1 ngành Sư phạm Tiếng Anh. Em sợ ra trường khó xin việc.', { stage: S.Y12 }],
  ['em sv nam 3 cntt, ra truong co de xin viec khong', { stage: S.Y34, q: 'future_of_major', cur: 'công nghệ thông tin' }],
  ['Em năm 4 sắp ra trường.', { stage: S.Y34 }],
  ['Em đang thực tập năm cuối ngành marketing', { stage: S.Y34, cur: 'marketing' }],
  ['em năm ba ngành luật, nên học thêm gì', { stage: S.Y34, cur: 'luật' }],
  ['Em là tân sinh viên ngành Dược', { stage: S.Y12, cur: 'dược' }],
  ['Em học năm thứ 2 ngành Logistics', { stage: S.Y12, cur: 'logistics' }],

  // ---- Giai đoạn chưa rõ: phải hỏi, không giả định
  ['Em muốn học tài chính ngân hàng', { known: false, tgt: 'tài chính', miss: ['stage'] }],
  ['Em học ít nhưng muốn có thu nhập cao', { known: false, miss: ['stage'] }],
  ['ngành marketing có tương lai không', { known: false, tgt: 'marketing', miss: ['stage'] }],
  ['muốn làm lập trình viên', { known: false, tgt: 'công nghệ thông tin', miss: ['stage'] }],
  ['Em là sinh viên muốn học thêm tiếng Anh', { known: false, miss: ['study_year'] }],
  ['em muon hoc nganh KT', { known: false, miss: ['stage', 'target_major'] }],

  // ---- Du học, cao học, khởi nghiệp
  ['Em muốn du học Nhật và cần IELTS.', { stage: S.ABROAD }],
  ['Em muốn học thạc sĩ quản trị kinh doanh', { stage: S.MASTER }],
  ['Em muốn khởi nghiệp mở quán cà phê', { stage: S.START }],
  ['Em làm freelance thiết kế, muốn mở studio riêng', { stage: S.START }],

  // ---- Từ dễ khớp nhầm
  ['Em học ít nên sợ không theo kịp', { known: false }],
  ['Em lớp 12, ai cũng bảo học kinh tế', { stage: S.T12, tgt: 'kinh tế' }],
  ['em lớp 12 muốn học AI', { stage: S.T12, tgt: 'trí tuệ nhân tạo' }],
  ['Em lớp 12 muốn học ngành IT', { stage: S.T12, tgt: 'công nghệ thông tin' }],
  ['Em lớp 12 phân vân văn học hay báo chí', { stage: S.T12, q: 'compare', tgt: 'văn học' }],
  ['Em lớp 12, học còn kém, muốn học điều dưỡng', { stage: S.T12, tgt: 'điều dưỡng' }],
  ['Em lớp 12 muốn học ngành y khoa ở Huế', { stage: S.T12, tgt: 'y khoa' }],
  ['Mình sinh năm 2006, đang học năm 2 ngành du lịch', { stage: S.Y12, cur: 'du lịch' }],
  ['Em học 3 năm cấp 3 ở Huế, giờ lớp 12 muốn học dược', { stage: S.T12, tgt: 'dược' }],

  // ---- Thêm cách nói tự nhiên
  ['tui năm 3 cntt mà thấy chán code quá, muốn qua marketing', { stage: S.SW, q: 'switch', cur: 'công nghệ thông tin', tgt: 'marketing' }],
  ['Em đang học năm nhất kế toán, có nên chuyển sang ngành tài chính ngân hàng không ạ', { stage: S.SW, q: 'switch', cur: 'kế toán', tgt: 'tài chính' }],
  ['năm 2 ngôn ngữ trung, muốn học lại từ đầu ngành dược', { stage: S.SW, cur: 'trung', tgt: 'dược' }],
  ['Em học CNTT năm 3, định thi lại vào ngành Y khoa', { stage: S.SW, q: 'switch', cur: 'công nghệ thông tin', tgt: 'y khoa' }],
  ['Sinh viên năm 2 marketing muốn rẽ sang ngành luật', { stage: S.SW, q: 'switch', cur: 'marketing', tgt: 'luật' }],
  ['em là sv năm 3 ngành du lịch, tính chuyển qua QTKD', { stage: S.SW, q: 'switch', cur: 'du lịch', tgt: 'quản trị kinh doanh' }],
  ['Em ra trường 1 năm rồi, đang làm sale, muốn chuyển sang ngành nhân sự', { stage: S.WORK, q: 'career_change', tgt: 'nhân' }],
  ['Em đang làm giáo viên tiểu học, muốn nhảy qua lập trình', { stage: S.WORK, q: 'career_change', tgt: 'công nghệ thông tin' }],
  ['đang làm kế toán, lương 9tr, muốn học thêm data để chuyển nghề', { stage: S.WORK }],
  ['em hs lop 12 khoi D muon hoc ngon ngu anh', { stage: S.T12, tgt: 'ngôn ngữ anh' }],
  ['Em 18 tuổi, sắp thi đại học, muốn học ngành logistics', { stage: S.T12, tgt: 'logistics' }],
  ['Em lớp 12 muốn đặt nguyện vọng 1 ngành marketing ở UEH', { stage: S.T12, tgt: 'marketing', adm: true }],
  ['Em lớp 12, được 26 điểm khối A00, muốn vào Bách khoa ngành cơ khí', { stage: S.T12, tgt: 'cơ khí', adm: true }],
  ['Con em học lớp 12 muốn theo ngành điều dưỡng', { stage: S.T12, tgt: 'điều dưỡng' }],
  ['Em lớp 11 khối A, nên chọn kỹ thuật phần mềm hay khoa học máy tính', { stage: S.T1011, q: 'compare' }],
  ['Em sinh viên năm 2 ngành Luật kinh tế, muốn biết ra trường làm gì', { stage: S.Y12, q: 'future_of_major', cur: 'luật kinh tế' }],
  ['em năm 4 kế toán, sắp ra trường nên học ACCA không', { stage: S.Y34, cur: 'kế toán' }],
  ['Em đang làm khóa luận tốt nghiệp ngành marketing', { stage: S.Y34, cur: 'marketing' }],
  ['Em là sinh viên cao đẳng năm 2 ngành điện', { stage: S.Y12, cur: 'điện' }],
  ['tư vấn giúp em ngành logistics', { known: false, tgt: 'logistics', miss: ['stage'] }],
  ['học dược ra trường lương bao nhiêu', { known: false, tgt: 'dược', miss: ['stage'] }],
  ['Em muốn đi du học Úc ngành điều dưỡng', { stage: S.ABROAD }],
  ['Em định học cao học ngành tài chính sau khi ra trường', { stage: S.MASTER }],

  // ---- Câu trả lời làm rõ: chỉ lấy câu trả lời, bỏ câu hỏi
  ['Em đang học năm 3 IT xong muốn nhảy qua Kte\n\n[THÔNG TIN BỔ SUNG TỪ NGƯỜI DÙNG]\n- Điểm thi tốt nghiệp THPT bạn dự kiến (tổng 3 môn)?: Bỏ qua', { stage: S.SW, adm: false, tgt: 'kinh tế' }],
  ['Em muốn học tài chính ngân hàng\n\n[THÔNG TIN BỔ SUNG TỪ NGƯỜI DÙNG]\n- Em đang ở giai đoạn nào?: Học sinh lớp 12', { stage: S.T12, known: true, tgt: 'tài chính', miss: [] }],
  ['Em muốn học tài chính ngân hàng\n\n[THÔNG TIN BỔ SUNG TỪ NGƯỜI DÙNG]\n- Em đang ở giai đoạn nào?: Đã đi làm, muốn đổi hướng', { stage: S.WORK, known: true }],
  ['Em là sinh viên muốn học thêm tiếng Anh\n\n[THÔNG TIN BỔ SUNG TỪ NGƯỜI DÙNG]\n- Em đang học năm mấy?: Năm 3', { stage: S.Y34, known: true }],
  ['em muon hoc nganh KT\n\n[THÔNG TIN BỔ SUNG TỪ NGƯỜI DÙNG]\n- Em đang ở giai đoạn nào?: Học sinh lớp 12\n- "KT" trong mô tả của em là ngành nào?: Kế toán', { stage: S.T12, tgt: 'kế toán', miss: [] }],
  ['Em năm 3 muốn chuyển ngành\n\n[THÔNG TIN BỔ SUNG TỪ NGƯỜI DÙNG]\n- Em muốn chuyển sang nhóm ngành nào?: Kinh tế - Kinh doanh', { stage: S.SW, tgt: 'kinh tế', miss: [] }],
  ['Em lớp 12 muốn học CNTT\n\n[THÔNG TIN BỔ SUNG TỪ NGƯỜI DÙNG]\n- Bạn định chuyển ngành theo cách nào?: Bỏ qua', { stage: S.T12 }]
];

const has = (actual, expected) => String(actual || '').toLowerCase().includes(String(expected).toLowerCase());

test(`Intent Profile hiểu đúng ${CASES.length} câu nói thật`, () => {
  const failures = [];
  for (const [text, exp] of CASES) {
    const i = buildIntent({ decision: text });
    const got = {
      stage: i.stage, known: i.stageKnown, q: i.questionType, cur: i.currentMajor?.name, tgt: i.targetMajor?.name,
      adm: i.needsAdmissionData, miss: i.missing.map(m => m.field)
    };
    const errs = [];
    if (exp.stage !== undefined && got.stage !== exp.stage) errs.push(`stage=${got.stage}≠${exp.stage}`);
    if (exp.known !== undefined && got.known !== exp.known) errs.push(`known=${got.known}≠${exp.known}`);
    if (exp.q !== undefined && got.q !== exp.q) errs.push(`q=${got.q}≠${exp.q}`);
    if (exp.cur !== undefined && !has(got.cur, exp.cur)) errs.push(`cur=${got.cur}≠${exp.cur}`);
    if (exp.tgt !== undefined && !has(got.tgt, exp.tgt)) errs.push(`tgt=${got.tgt}≠${exp.tgt}`);
    if (exp.adm !== undefined && got.adm !== exp.adm) errs.push(`adm=${got.adm}≠${exp.adm}`);
    if (exp.miss !== undefined && JSON.stringify(got.miss) !== JSON.stringify(exp.miss)) errs.push(`miss=${JSON.stringify(got.miss)}≠${JSON.stringify(exp.miss)}`);
    if (errs.length) failures.push(`"${text.split('\n')[0].slice(0, 70)}": ${errs.join(', ')}`);
  }
  assert.equal(failures.length, 0, `\n${failures.join('\n')}`);
});

test('câu "hệ thống hiểu": nói đúng giai đoạn, ngành hiện tại và ngành đích, xưng "em"', () => {
  const u = buildIntent({ decision: 'Em đang học năm 3 IT xong muốn nhảy qua Kte' }).understanding;
  assert.match(u, /^Hệ thống hiểu em/);
  assert.match(u, /năm 3/);
  assert.match(u, /Công nghệ thông tin/);
  assert.match(u, /chuyển sang ngành Kinh tế/);
  assert.doesNotMatch(u, /\bbạn\b|điểm/);
  assert.match(buildIntent({ decision: 'Em muốn học tài chính ngân hàng' }).understanding, /chưa rõ/);
});

test('điểm: form hoặc câu mô tả có điểm thì hasScore; không có thì không', () => {
  assert.equal(buildIntent({ decision: 'Em đang học năm 3 IT xong muốn nhảy qua Kte' }).hasScore, false);
  assert.equal(buildIntent({ decision: 'Em lớp 12 muốn học dược', expectedScore: 24 }).hasScore, true);
  assert.equal(buildIntent({ decision: 'lop 12 em du kien duoc 24,5 diem muon hoc marketing' }).hasScore, true);
  assert.equal(buildIntent({ decision: 'Em lớp 12 điểm dự kiến 25 muốn học luật' }).hasScore, true);
  assert.equal(buildIntent({ decision: 'Em học năm 3 có 2 lựa chọn' }).hasScore, false);
});
