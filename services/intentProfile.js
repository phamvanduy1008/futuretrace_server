/**
 * Intent Profile: MỘT nơi duy nhất hiểu người dùng muốn gì, dùng chung cho toàn hệ thống
 * (giai đoạn học, câu hỏi làm rõ, Fact Sheet, prompt mô phỏng và lộ trình).
 *
 * Trước đây có 3 bộ nhận diện riêng (geminiService, clarificationService, knowledgeService) với quy tắc lệch nhau:
 * câu "Em đang học năm 3 IT xong muốn nhảy qua Kte" bị hiểu là sinh viên năm cuối ngành IT, nên Fact Sheet lấy
 * điểm chuẩn và lương ngành IT thay vì ngành Kinh tế.
 *
 * Nguyên tắc:
 *  - Chỉ dùng quy tắc (không gọi AI): nhanh (< 2 ms), ổn định, kiểm thử được.
 *  - Hiểu cách nói thông dụng: viết tắt (Kte, QTKD, CNTT, IT...), không dấu, "nhảy qua", "qua", "bỏ ... học ...".
 *  - Không đoán ngầm: thông tin quan trọng còn thiếu được liệt kê trong `missing` để hỏi lại (tối đa 2 câu),
 *    phần còn lại được nói rõ trong câu `understanding` để người dùng sửa nếu sai.
 *  - Câu trả lời làm rõ ("[THÔNG TIN BỔ SUNG TỪ NGƯỜI DÙNG]") chỉ lấy PHẦN TRẢ LỜI, bỏ phần câu hỏi
 *    (câu hỏi "Điểm thi tốt nghiệp THPT..." không được làm người dùng thành học sinh lớp 12).
 */

const { normText } = require('./careerModelService').internals;

const CLARIFY_MARK = '[THÔNG TIN BỔ SUNG TỪ NGƯỜI DÙNG]';

// ------------------------------------------------------------------ chuẩn hóa

/**
 * Viết tắt / cách gọi tắt -> tên đầy đủ (chạy trên chữ đã chuẩn hóa, có ranh giới từ).
 * Không mở rộng các viết tắt mơ hồ ("kt" có thể là kế toán, kinh tế hoặc kỹ thuật): xem AMBIGUOUS.
 */
const ABBREVIATIONS = [
  // Từ ghép thường gặp chứa tên ngành: "phân vân học" không phải ngành Văn học
  [/\bphan van\b/g, 'phanvan'],
  [/\bk ?te\b/g, 'kinh te'],
  [/\bkinh te hoc\b/g, 'kinh te'],
  [/\bk ?toan\b/g, 'ke toan'],
  [/\bqtkd\b/g, 'quan tri kinh doanh'],
  [/\bqt ?kinh doanh\b/g, 'quan tri kinh doanh'],
  [/\btcnh\b/g, 'tai chinh ngan hang'],
  [/\bcntt\b/g, 'cong nghe thong tin'],
  [/\bktpm\b/g, 'ky thuat phan mem'],
  [/\bkhmt\b/g, 'khoa hoc may tinh'],
  [/\battt\b/g, 'an toan thong tin'],
  [/\bhttt\b/g, 'he thong thong tin'],
  [/\bmkt\b/g, 'marketing'],
  [/\bmar\b/g, 'marketing'],
  [/\btmdt\b/g, 'thuong mai dien tu'],
  [/\bkdqt\b/g, 'kinh doanh quoc te'],
  [/\bxnk\b/g, 'xuat nhap khau'],
  [/\bqhcc\b/g, 'quan he cong chung'],
  [/\bnna\b/g, 'ngon ngu anh'],
  [/\bnn anh\b/g, 'ngon ngu anh'],
  [/\bdtvt\b/g, 'dien tu vien thong'],
  [/\bsu pham\s+(toan|van|tin|anh|ly|hoa|sinh|su|dia)\b/g, 'su pham $1'],
  [/\bsp\s+(toan|van|tin|anh|ly|hoa|sinh|su|dia)\b/g, 'su pham $1'],
  [/\bdh\b/g, 'dai hoc'],
  [/\bdai hoc\b/g, 'dai hoc'],
  [/\bsv\b/g, 'sinh vien'],
  [/\bhs\b/g, 'hoc sinh'],
  [/\bc3\b/g, 'cap 3'],
  [/\blop muoi hai\b/g, 'lop 12'],
  [/\blop muoi mot\b/g, 'lop 11'],
  [/\blop muoi\b/g, 'lop 10']
];

/** Viết tắt mơ hồ: không tự đoán, đưa vào `missing` để hỏi */
const AMBIGUOUS = [
  { re: /\b(nganh|hoc|qua|sang|theo) kt\b/, token: 'KT', options: ['Kinh tế', 'Kế toán', 'Kỹ thuật'] },
  { re: /\b(nganh|hoc|qua|sang|theo) ck\b/, token: 'CK', options: ['Cơ khí', 'Chứng khoán'] }
];

/**
 * "IT"/"AI" viết tắt: chữ thường "it", "ai" là từ tiếng Việt không dấu (ít, ai, tài...), nên chỉ mở rộng khi
 * viết hoa trong câu gốc hoặc đứng sau từ chỉ ngành/học.
 */
const expandItAi = (raw, norm) => {
  let out = norm;
  if (/\bIT\b/.test(raw) || /\b(nganh|hoc|dan|ve|qua|sang|theo|ben|lam) it\b/.test(norm)) out = out.replace(/\bit\b/g, 'cong nghe thong tin');
  if (/\bAI\b/.test(raw) || /\b(nganh|hoc|ve|qua|sang|theo|lam) ai\b/.test(norm)) out = out.replace(/\bai\b/g, 'tri tue nhan tao');
  return out;
};

const normalize = (raw) => {
  let n = ` ${normText(raw)} `;
  for (const [re, rep] of ABBREVIATIONS) n = n.replace(re, rep);
  n = expandItAi(String(raw || ''), n);
  return ` ${n.replace(/\s+/g, ' ').trim()} `;
};

/** Tách câu mô tả gốc và phần trả lời làm rõ (chỉ lấy câu trả lời, bỏ câu hỏi) */
const splitClarifications = (decision = '', clarifications = []) => {
  const text = String(decision || '');
  const idx = text.indexOf(CLARIFY_MARK);
  const main = idx >= 0 ? text.slice(0, idx) : text;
  const answers = [];
  if (idx >= 0) {
    for (const line of text.slice(idx + CLARIFY_MARK.length).split('\n')) {
      const m = line.match(/^\s*-\s*.*?[?:]\s*([^?]*)$/);
      const ans = (m ? m[1] : '').trim();
      if (ans && !/^bỏ qua$/i.test(ans)) answers.push(ans);
    }
  }
  if (Array.isArray(clarifications)) answers.push(...clarifications.map(String));
  return { main: main.trim(), answers };
};

// ------------------------------------------------------------------ giai đoạn học

const STAGE_LABELS = {
  DU_HOC_QUOC_TE: 'Định hướng Du học & Học bổng Quốc tế',
  THAC_SI_NGHIEN_CUU: 'Sinh viên định hướng Thạc sĩ & Nghiên cứu Sau đại học',
  THPT_CHON_TO_HOP: 'Học sinh THPT (Lớp 10-11: Chọn tổ hợp & Định hướng sớm)',
  THPT_ON_THI_DAI_HOC: 'Học sinh THPT Lớp 12 (Ôn thi tốt nghiệp & Xét tuyển Đại học)',
  KHOI_NGHIEP_FREELANCE: 'Khởi nghiệp, Freelancer & Xây dựng sự nghiệp độc lập',
  CHUYEN_NGANH_SONG_BANG: 'Người học Song bằng / Chuyển hướng chuyên ngành',
  CHUYEN_NGANH_DI_LAM: 'Đã tốt nghiệp / Đi làm & Chuyển đổi nghề nghiệp',
  DAI_HOC_CHUYEN_NGANH_THUC_TAP: 'Sinh viên Chuyên ngành & Năm cuối (Thực tập, Đồ án & Chuẩn bị việc làm)',
  DAI_HOC_DAI_CUONG: 'Sinh viên Đại cương (Năm 1-2: Xây dựng nền tảng & Hội nhập)'
};

/** Nhãn ngắn để viết câu "hệ thống hiểu" */
const STAGE_SHORT = {
  DU_HOC_QUOC_TE: 'đang định hướng du học',
  THAC_SI_NGHIEN_CUU: 'đang định hướng học sau đại học',
  THPT_CHON_TO_HOP: 'đang học lớp 10-11',
  THPT_ON_THI_DAI_HOC: 'đang học lớp 12',
  KHOI_NGHIEP_FREELANCE: 'đang khởi nghiệp hoặc làm tự do',
  CHUYEN_NGANH_DI_LAM: 'đã tốt nghiệp và đang đi làm',
  CHUYEN_NGANH_SONG_BANG: 'đang là sinh viên',
  DAI_HOC_CHUYEN_NGANH_THUC_TAP: 'đang là sinh viên năm 3-4',
  DAI_HOC_DAI_CUONG: 'đang là sinh viên năm 1-2'
};

const YEAR_WORD = { 1: '1', nhat: '1', mot: '1', 2: '2', hai: '2', 3: '3', ba: '3', 4: '4', tu: '4', bon: '4', 5: '5', nam: '5', cuoi: 'cuoi' };

/** Năm học đại học người dùng nói tới ("năm 3", "năm ba", "năm thứ 3", "năm cuối"), null nếu không có */
const detectStudyYear = (n) => {
  // Không bắt "3 năm" (thời lượng) hay "năm 2025" (năm dương lịch)
  const m = n.match(/\b(?:sinh vien |sv |dang hoc |hoc )?nam (?:thu )?(1|2|3|4|5|nhat|hai|ba|tu|bon|cuoi)\b(?! \d)/);
  if (!m) return null;
  return YEAR_WORD[m[1]] || null;
};

const RE = {
  abroad: /\b(du hoc|dinh cu|nuoc ngoai|hoc bong toan phan quoc te)\b/,
  master: /\b(thac si|master|sau dai hoc|cao hoc|nghien cuu sinh|phd|tien si|luan van thac si)\b/,
  grade1011: /\b(lop 10|lop 11|chon to hop|to hop khtn|to hop khxh)\b/,
  grade12: /\b(lop 12|on thi|tot nghiep thpt|thi dai hoc|thi thpt|nguyen vong|dgnl|dgtd|danh gia nang luc|xet hoc ba|si tu)\b/,
  highschool: /\b(thpt|cap 3|hoc sinh)\b/,
  startup: /\b(khoi nghiep|startup|freelance|freelancer|lam tu do|kinh doanh rieng|mo quan|mo studio|agency)\b/,
  working: /\b(moi ra truong|da ra truong|vua ra truong|da tot nghiep|vua tot nghiep|dang lam viec|dang di lam|da di lam|di lam duoc|lam viec duoc|nguoi di lam|nhan vien van phong|chuyen nghe|career change|nhay viec|doi viec|nghi viec|kinh nghiem \d+ nam|\d+ nam kinh nghiem|di lam \d+ nam)\b/,
  workingSalary: /\b(luong hien tai|thu nhap hien tai|dang huong luong|muc luong \d+|luong \d+ ?(trieu|tr))\b/,
  notYetGraduated: /\b(sap ra truong|chua ra truong|khi ra truong|sau khi ra truong|so ra truong|lo ra truong)\b/,
  university: /\b(sinh vien|dai hoc|cao dang|tan sinh vien|hoc ky|tin chi|gpa)\b/,
  finalYear: /\b(thuc tap|khoa luan|do an tot nghiep|nam cuoi|sap ra truong)\b/,
  dualDegree: /\b(song bang|song nganh|van bang 2|van bang hai|hoc them bang|bang 2)\b/
};

/**
 * Cụm báo hiệu ĐỔI SANG ngành khác. Ngành đích nằm SAU cụm này.
 * "chuyên ngành X" (tên chuyên ngành) KHÔNG phải cụm chuyển.
 */
const SWITCH_CUE = /\b(chuyen sang|chuyen qua|doi sang|doi qua|nhay sang|nhay qua|xoay sang|xoay qua|re sang|re qua|chuyen huong sang|chuyen huong qua|re huong sang|re huong qua|dinh huong qua|sang hoc|qua hoc|chuyen nganh sang|chuyen nganh qua|sang nganh|qua nganh|sang phia|qua phia|sang ben|qua ben|bo nganh|bo [a-z ]{2,40}? (de|di|ma|roi) (hoc|theo|lam)|(muon|tinh|dinh|se|xin|duoc|co nen) (qua|sang)|hoc lai|thi lai)\b/;
/** Muốn chuyển nhưng không nói đích ("muốn chuyển ngành", "đổi ngành") */
const SWITCH_WISH = /\b(muon chuyen nganh|chuyen nganh khac|doi nganh|muon doi nganh|bo nganh|chuyen huong|re huong|lam lai tu dau)\b/;
/** So sánh hai lựa chọn: "X hay Y", "giữa X và Y", "X hoặc Y" */
const COMPARE_CUE = /\b(hay la|hay|hoac la|hoac|giua)\b/;
/** Hỏi về tương lai của chính ngành đang học */
const FUTURE_CUE = /\b(tuong lai|ra truong (co )?(lam gi|de xin viec|kho)|co nen theo tiep|co nen hoc tiep|nganh nay (ra sao|the nao|co tot)|co viec (khong|lam))\b/;
/** Ngành đang học (đứng trước tên ngành) */
const CURRENT_CUE = /\b(dang hoc|hoc nganh|sinh vien nganh|sinh vien|theo hoc|da hoc|tot nghiep nganh|tot nghiep|lam nghe|dang lam)\b/;

const detectStage = (n, { switching, answers }) => {
  const a = normalize(answers.join(' . '));
  // 1. Câu trả lời làm rõ về giai đoạn là chắc chắn nhất
  if (/\bhoc sinh lop 10 11\b/.test(a)) return { stage: 'THPT_CHON_TO_HOP', known: true };
  if (/\bhoc sinh lop 12\b/.test(a)) return { stage: 'THPT_ON_THI_DAI_HOC', known: true };
  if (/\bda di lam\b/.test(a)) return { stage: 'CHUYEN_NGANH_DI_LAM', known: true };
  const text = `${n} ${a}`;
  const year = detectStudyYear(text);
  const answeredStudent = /\bsinh vien dai hoc cao dang\b/.test(a);

  if (RE.abroad.test(text)) return { stage: 'DU_HOC_QUOC_TE', known: true };
  if (RE.master.test(text)) return { stage: 'THAC_SI_NGHIEN_CUU', known: true };
  const isHighschool = RE.highschool.test(text) || RE.grade12.test(text) || RE.grade1011.test(text);
  // "đại học" đứng một mình là đích của học sinh THPT ("muốn vào đại học"), chỉ tính là sinh viên khi không có tín hiệu THPT
  const isUniversity = /\b(sinh vien|tan sinh vien|cao dang|hoc ky|tin chi|gpa)\b/.test(text) || year !== null || answeredStudent ||
    (!isHighschool && /\bdai hoc\b/.test(text) && !/\b(vao|thi|len|xet tuyen vao|hoc) dai hoc\b/.test(text)) ||
    (switching && /\b(dang hoc nganh|hoc nganh|nganh dang hoc|dang hoc)\b/.test(text) && !isHighschool);
  if (RE.grade1011.test(text) && !isUniversity) return { stage: 'THPT_CHON_TO_HOP', known: true };
  if (RE.grade12.test(text) && !(year && /\bsinh vien\b/.test(text))) return { stage: 'THPT_ON_THI_DAI_HOC', known: true };
  if (RE.highschool.test(text) && !isUniversity && /\b(dai hoc|nganh|truong|thi)\b/.test(text)) return { stage: 'THPT_ON_THI_DAI_HOC', known: true };
  if (RE.startup.test(text)) return { stage: 'KHOI_NGHIEP_FREELANCE', known: true };
  // "đi làm" chung chung (không phải "đi làm thêm") chỉ tính khi không có tín hiệu sinh viên / THPT
  const genericWork = (/\bdi lam\b(?! them)/.test(text) ||
    /\b(ra truong (\d+|mot|hai|ba) (nam|thang)|ra truong duoc|dang lam (?!bai|do an|khoa luan|luan van|bai tap|quen|them|thu)[a-z]+)\b/.test(text)) &&
    !isUniversity && !isHighschool;
  const working = (RE.working.test(text) || RE.workingSalary.test(text) || genericWork) && !RE.notYetGraduated.test(text) && year === null;
  if (working) return { stage: 'CHUYEN_NGANH_DI_LAM', known: true };
  // Sinh viên muốn chuyển / học thêm ngành khác (bất kể năm mấy)
  if (RE.dualDegree.test(text) || ((isUniversity || year !== null) && (switching || SWITCH_WISH.test(text)))) {
    return { stage: 'CHUYEN_NGANH_SONG_BANG', known: true };
  }
  if (year === '3' || year === '4' || year === '5' || year === 'cuoi' || (RE.finalYear.test(text) && year === null && isUniversity)) {
    return { stage: 'DAI_HOC_CHUYEN_NGANH_THUC_TAP', known: true };
  }
  if (year === '1' || year === '2' || /\b(dai cuong|tan sinh vien)\b/.test(text)) return { stage: 'DAI_HOC_DAI_CUONG', known: true };
  if (RE.finalYear.test(text)) return { stage: 'DAI_HOC_CHUYEN_NGANH_THUC_TAP', known: true };
  // Là sinh viên nhưng không rõ năm: tạm hiểu năm 1-2, ghi nhận để hỏi
  if (isUniversity) return { stage: 'DAI_HOC_DAI_CUONG', known: false, partial: 'student' };
  // Không có tín hiệu: KHÔNG giả định ngầm. Giữ mã mặc định cho bộ tính toán nhưng đánh dấu chưa rõ.
  return { stage: 'DAI_HOC_DAI_CUONG', known: false };
};

// ------------------------------------------------------------------ ngành

let kbRef = null;
const kb = () => {
  if (!kbRef) kbRef = require('./knowledgeService');
  return kbRef;
};

/** Mọi cụm tên ngành trong câu (vị trí trên chuỗi chuẩn hóa), bỏ cụm nằm trong cụm dài hơn */
const findMajors = (n) => {
  const found = kb().findMajorMentions(n);
  // Hai cụm chồng lên nhau ("nganh luat" và "luat kinh te"): giữ cụm dài hơn
  const overlaps = (a, b) => a.pos < b.pos + b.phrase.length && b.pos < a.pos + a.phrase.length;
  return found.filter(m => !found.some(o => o !== m && overlaps(o, m) &&
    (o.phrase.length > m.phrase.length || (o.phrase.length === m.phrase.length && o.pos < m.pos))));
};

/** Câu băn khoăn về hoàn cảnh: "nhà em kinh tế không dư dả" không phải ngành Kinh tế */
const CONCERN_AFTER = /^\s*(gia dinh|nha|khong du|kho khan|eo hep|han hep|khong kha|chua on|yeu|kem)/;
const isConcern = (n, m) => {
  const before = n.slice(Math.max(0, m.pos - 18), m.pos);
  const after = n.slice(m.pos + m.phrase.length + 1, m.pos + m.phrase.length + 25);
  return m.phrase === 'kinh te' && (/\b(nha|gia dinh|dieu kien|hoan canh)( em| minh| toi)?\s*$/.test(before) || CONCERN_AFTER.test(after));
};

const majorRef = (m) => (m ? { code: m.code, phrase: m.phrase, name: kb().majorDisplayName(m.code, m.phrase) } : null);

const detectMajors = (n, { stage, answers }) => {
  const all = findMajors(n).filter(m => !isConcern(n, m)).sort((x, y) => x.pos - y.pos);
  const cue = n.match(SWITCH_CUE);
  let current = null;
  let target = null;
  let alternatives = [];
  let questionType = 'general';

  if (cue) {
    const cueEnd = cue.index + cue[0].length;
    const after = all.filter(m => m.pos >= cueEnd - 1);
    const before = all.filter(m => m.pos < cue.index);
    target = after[0] || null;
    current = before.length ? before[before.length - 1] : null;
    // "bỏ (ngành) X để học Y": X là ngành hiện tại, Y là ngành đích
    if (/^ ?bo /.test(cue[0])) {
      const inCue = all.filter(m => m.pos >= cue.index && m.pos < cueEnd);
      const rest = all.filter(m => m.pos >= cueEnd - 1);
      current = inCue[0] || before[before.length - 1] || null;
      target = rest[0] || null;
    } else if (/^ ?bo nganh/.test(cue[0]) && after.length) {
      current = after[0];
      target = after[1] || null;
    }
    questionType = stage === 'CHUYEN_NGANH_DI_LAM' ? 'career_change' : 'switch';
  } else if (all.length >= 2 && COMPARE_CUE.test(n)) {
    // "học X hay Y", "giữa X và Y": hai lựa chọn ngang nhau
    questionType = 'compare';
    target = all[0];
    alternatives = all.slice(1, 3);
  } else if (all.length) {
    const curCue = n.match(CURRENT_CUE);
    const isLearnerNow = /^(DAI_HOC|CHUYEN_NGANH)/.test(stage);
    // Sinh viên nhắc một ngành mà không có cụm chuyển: đó là ngành đang học ("em năm ba ngành luật")
    if (isLearnerNow && stage !== 'CHUYEN_NGANH_DI_LAM' && (curCue || /^DAI_HOC/.test(stage))) {
      current = (curCue && all.find(m => m.pos >= curCue.index)) || all[0];
      target = SWITCH_WISH.test(n) ? null : current;
      questionType = SWITCH_WISH.test(n) ? 'switch' : FUTURE_CUE.test(n) || stage.startsWith('DAI_HOC') ? 'future_of_major' : 'general';
    } else {
      target = all.sort((x, y) => y.phrase.length - x.phrase.length)[0];
      questionType = /^THPT/.test(stage) ? 'choose_major' : (stage === 'CHUYEN_NGANH_DI_LAM' ? 'career_change' : 'general');
    }
  } else if (SWITCH_WISH.test(n)) {
    questionType = stage === 'CHUYEN_NGANH_DI_LAM' ? 'career_change' : 'switch';
  } else if (/^THPT/.test(stage)) {
    questionType = 'choose_major';
  }

  // Ngành đích lấy từ câu trả lời làm rõ (vd chọn "Kinh tế" khi được hỏi viết tắt "KT")
  if (!target && answers.length) {
    const fromAnswers = findMajors(normalize(answers.join(' . ')));
    if (fromAnswers.length) target = fromAnswers[0];
  }
  if (current && target && current.code === target.code && questionType === 'switch') target = null;
  return { current: majorRef(current), target: majorRef(target), alternatives: alternatives.map(majorRef), questionType, switching: !!cue };
};

// ------------------------------------------------------------------ hồ sơ ý định

// "25 điểm", "25đ", "điểm dự kiến 25", "dự kiến được 24,5", "thi được 26"
const SCORE_IN_TEXT = /\b(\d{1,2}(?:[ .,]\d{1,2})?) ?(diem|d)\b|\b(?:diem|du kien|thi duoc|thi khoang|duoc khoang)(?: thi)?(?: du kien)?(?: duoc)?(?: khoang| tam| la)? (\d{1,2}(?:[ .,]\d{1,2})?)\b/;

/**
 * @param {object} input  { decision, otherFactors?, clarifications?, expectedScore?, programId? }
 * @returns {object} Intent Profile (xem README đầu file)
 */
const buildIntent = (input = {}) => {
  const { main, answers } = splitClarifications(input.decision, input.clarifications);
  const raw = `${main} ${input.otherFactors || ''} ${input.educationLevel || ''}`;
  const n = normalize(raw);
  const switchingCue = SWITCH_CUE.test(n);
  const st = detectStage(n, { switching: switchingCue, answers });
  const majors = detectMajors(n, { stage: st.stage, answers });

  const scoreMatch = n.match(SCORE_IN_TEXT);
  // normText biến "24,5" thành "24 5": ghép lại phần thập phân
  const textScore = scoreMatch ? Number(String(scoreMatch[1] || scoreMatch[3]).replace(/[ ,]/, '.')) : null;
  const formScore = Number(input.expectedScore);
  const hasScore = (Number.isFinite(formScore) && input.expectedScore !== '' && input.expectedScore !== null && input.expectedScore !== undefined && formScore > 0)
    || (textScore !== null && textScore > 0 && textScore <= 30);
  const admissionTopic = /\b(diem chuan|xet tuyen|nguyen vong|thi dai hoc|thi lai|thi tot nghiep|diem san|to hop|hoc ba)\b/.test(n);
  // Dữ liệu tuyển sinh (điểm chuẩn, xác suất đỗ) chỉ phù hợp khi người dùng sắp/đang xét tuyển
  const needsAdmissionData = /^THPT/.test(st.stage) || hasScore || admissionTopic;

  const missing = [];
  const ambiguous = AMBIGUOUS.find(a => a.re.test(n));
  if (!st.known && st.partial !== 'student') missing.push({ field: 'stage' });
  else if (!st.known && st.partial === 'student') missing.push({ field: 'study_year' });
  if (ambiguous && !majors.target) missing.push({ field: 'target_major', ambiguous: ambiguous.token, options: ambiguous.options });
  else if ((majors.questionType === 'switch' || majors.questionType === 'career_change') && !majors.target) missing.push({ field: 'target_major', mode: 'switch' });
  // Học sinh chọn ngành nhưng chưa nói ngành nào (và chưa chọn chương trình trên form): không có gì để mô phỏng
  else if (majors.questionType === 'choose_major' && !majors.target && !input.programId) missing.push({ field: 'target_major', mode: 'choose' });

  const intent = {
    stage: st.stage,
    stageKnown: st.known,
    stageLabel: st.known ? STAGE_LABELS[st.stage] : 'Chưa rõ giai đoạn học',
    studyYear: detectStudyYear(`${n} ${normalize(answers.join(' . '))}`),
    questionType: majors.questionType,
    currentMajor: majors.current,
    targetMajor: majors.target,
    alternatives: majors.alternatives,
    hasScore,
    needsAdmissionData,
    missing,
    normalized: n.trim()
  };
  intent.understanding = describeIntent(intent);
  return intent;
};

const lowerFirst = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const majorText = (m) => (m ? `ngành ${m.name}` : '');

/** Câu "hệ thống hiểu" (xưng hô "em" như toàn bộ nội dung AI), hiển thị đầu kết quả để người dùng sửa nếu sai */
const describeIntent = (intent) => {
  const cur = intent.currentMajor;
  const tgt = intent.targetMajor;
  let who = intent.stageKnown ? STAGE_SHORT[intent.stage] : null;
  const year = intent.studyYear && intent.studyYear !== 'cuoi' ? intent.studyYear : null;
  if (who && /sinh viên/.test(who) && year) who = `đang là sinh viên năm ${year}`;
  else if (who && /sinh viên/.test(who) && intent.studyYear === 'cuoi') who = 'đang là sinh viên năm cuối';

  // Phần 1: em là ai (kèm ngành đang học / đã học)
  let head = '';
  if (who && cur) head = `em ${who} ${intent.stage === 'CHUYEN_NGANH_DI_LAM' ? 'từ ' : ''}${majorText(cur)}`;
  else if (who) head = `em ${who}`;
  else if (cur) head = `em đang học ${majorText(cur)}`;

  // Phần 2: em muốn gì
  let want = '';
  switch (intent.questionType) {
    case 'switch':
      want = tgt ? `đang cân nhắc chuyển sang ${majorText(tgt)}` : 'muốn chuyển sang ngành khác nhưng chưa nói rõ ngành nào';
      break;
    case 'career_change':
      want = tgt ? `muốn chuyển hướng sang ${majorText(tgt)}` : 'muốn chuyển hướng nghề nghiệp';
      break;
    case 'compare':
      want = `đang phân vân giữa ${[tgt, ...intent.alternatives].filter(Boolean).map(m => m.name).join(' và ')}`;
      break;
    case 'choose_major':
      want = tgt ? `đang cân nhắc học ${majorText(tgt)}` : 'đang chọn ngành';
      break;
    case 'future_of_major':
      want = cur && tgt && cur.code === tgt.code ? 'muốn biết triển vọng của ngành này' : `muốn biết triển vọng của ${tgt ? majorText(tgt) : 'ngành đang học'}`;
      break;
    default:
      if (tgt && !(cur && cur.code === tgt.code)) want = `quan tâm tới ${majorText(tgt)}`;
  }
  if (!head && !want) return 'Hệ thống chưa xác định rõ giai đoạn học và ngành em quan tâm.';
  const body = head && want ? `${head}, ${want}` : head || `em ${want}`;
  let s = `Hệ thống hiểu ${body}.`;
  if (!intent.stageKnown) s += ' Giai đoạn học của em chưa rõ nên kết quả sẽ mang tính tổng quát.';
  return s.replace(/\s{2,}/g, ' ');
};

module.exports = {
  buildIntent,
  normalize,
  splitClarifications,
  detectStudyYear,
  STAGE_LABELS,
  CLARIFY_MARK,
  SWITCH_CUE,
  internals: { detectStage, detectMajors, describeIntent, lowerFirst }
};
