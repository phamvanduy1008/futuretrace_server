/**
 * Câu hỏi "Làm rõ thông tin" trước khi mô phỏng (không gọi AI, < 1 ms).
 *
 * Nguyên tắc:
 * - Giai đoạn học quyết định bộ câu hỏi (chuyển ngành, lớp 10-11, lớp 12, sinh viên, đã đi làm...).
 *   Mô tả không nói rõ giai đoạn thì hỏi giai đoạn trước.
 * - Ngành được nhận diện theo NGÀNH ĐÍCH (phần sau "chuyển sang", "muốn học", "thi vào"...),
 *   nhóm cụ thể được xét trước nhóm chung (vd "quản trị văn phòng" trước "quản trị"), có ranh giới từ.
 * - Câu hỏi bám mục tiêu người học nêu (vd "thu nhập cao" -> hỏi mức thu nhập kỳ vọng).
 * - Tối đa 3 câu, mỗi câu 3-4 lựa chọn (giao diện chỉ cho chọn, bắt buộc trả lời đủ).
 */

const toAscii = (s) => String(s || '').replace(/đ/g, 'd').replace(/Đ/g, 'D').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Thứ tự quan trọng: nhóm cụ thể trước nhóm chung. Mẫu chạy trên chữ không dấu, có ranh giới từ. */
const DOMAINS = [
  {
    key: 'office_admin', label: 'Hành chính - Văn phòng',
    re: /\b(quan tri van phong|van phong|hanh chinh|van thu|luu tru hoc|thu ky|tro ly giam doc)\b/,
    branches: ['Thư ký - Trợ lý lãnh đạo', 'Hành chính - Nhân sự doanh nghiệp', 'Văn thư - Lưu trữ và quản lý hồ sơ số', 'Chuyên viên hành chính cơ quan nhà nước']
  },
  {
    key: 'hospitality', label: 'Du lịch - Khách sạn - Nhà hàng',
    re: /\b(du lich|khach san|lu hanh|nha hang|f&b|huong dan vien)\b/,
    branches: ['Quản trị khách sạn - resort', 'Lữ hành - Hướng dẫn du lịch', 'Nhà hàng - Ẩm thực - Sự kiện']
  },
  {
    key: 'medical', label: 'Y - Dược - Sức khỏe',
    re: /\b(y khoa|y duoc|y hoc|bac si|duoc hoc|duoc si|nha khoa|rang ham mat|dieu duong|y te|nganh y|hoc y|ky thuat y hoc|xet nghiem)\b/,
    branches: ['Bác sĩ đa khoa', 'Răng - Hàm - Mặt', 'Dược học', 'Điều dưỡng / Kỹ thuật y học']
  },
  {
    key: 'law', label: 'Luật',
    re: /\b(luat|phap ly|phap che|tu phap|luat su)\b/,
    branches: ['Luật kinh tế - Pháp chế doanh nghiệp', 'Luật sư tranh tụng', 'Luật quốc tế - Thương mại quốc tế', 'Công chức tư pháp (tòa án, viện kiểm sát, công chứng)']
  },
  {
    key: 'it', label: 'Công nghệ thông tin',
    re: /\b(cntt|cong nghe thong tin|phan mem|lap trinh|tri tue nhan tao|khoa hoc may tinh|an toan thong tin|an ninh mang|he thong thong tin|khoa hoc du lieu|developer|ky thuat may tinh)\b/,
    // "AI", "IT" chỉ tính khi viết hoa trong câu gốc ("ai", "it" là từ thường trong tiếng Việt không dấu: tài, hai, lại...)
    raw: /\b(AI|IT)\b/,
    branches: ['Kỹ thuật phần mềm', 'Trí tuệ nhân tạo - Khoa học dữ liệu', 'An toàn thông tin', 'Hệ thống thông tin - Quản trị mạng']
  },
  {
    key: 'education', label: 'Sư phạm - Giáo dục',
    re: /\b(su pham|giao duc|giao vien|giang vien|mam non|tieu hoc)\b/,
    branches: ['Giáo viên THCS/THPT', 'Giáo dục mầm non - tiểu học', 'Giảng dạy ngoại ngữ', 'Quản lý giáo dục - Tư vấn học đường']
  },
  {
    key: 'design', label: 'Thiết kế - Kiến trúc - Mỹ thuật',
    re: /\b(thiet ke|do hoa|kien truc|my thuat|noi that|ui\/ux|ux|designer|hoat hinh)\b/,
    branches: ['Thiết kế đồ họa - UI/UX', 'Kiến trúc - Nội thất', 'Hoạt hình - Game - Dựng phim']
  },
  {
    key: 'language', label: 'Ngôn ngữ - Biên phiên dịch',
    re: /\b(ngon ngu|tieng anh|tieng nhat|tieng trung|tieng han|tieng duc|tieng phap|bien dich|phien dich|dong phuong hoc)\b/,
    branches: ['Biên - phiên dịch', 'Làm việc tại doanh nghiệp FDI', 'Giảng dạy ngoại ngữ', 'Du lịch - Dịch vụ cần ngoại ngữ']
  },
  {
    key: 'engineering', label: 'Kỹ thuật - Công nghệ',
    re: /\b(ky thuat|co khi|tu dong hoa|dien tu|vien thong|dien|xay dung|o to|co dien tu|robot|ban dan|vi mach)\b/,
    branches: ['Cơ khí - Cơ điện tử - Tự động hóa', 'Điện - Điện tử - Viễn thông - Bán dẫn', 'Xây dựng - Kết cấu', 'Ô tô - Năng lượng']
  },
  {
    key: 'business', label: 'Kinh tế - Kinh doanh',
    re: /\b(kinh te|marketing|quan tri kinh doanh|qtkd|tai chinh|ngan hang|logistics|chuoi cung ung|thuong mai|kinh doanh|ke toan|kiem toan|nhan su|quan tri)\b/,
    branches: ['Marketing - Thương mại điện tử', 'Tài chính - Ngân hàng', 'Kế toán - Kiểm toán', 'Logistics - Kinh doanh quốc tế']
  }
];

/** Cụm mở đầu ngành đích (đồng bộ với intentProfile.SWITCH_CUE: "nhảy qua", "muốn qua", "xoay sang"...) */
const SWITCH_CUE = /\b(chuyen sang|chuyen qua|doi sang|doi qua|nhay sang|nhay qua|xoay sang|xoay qua|re sang|re qua|chuyen nganh sang|chuyen nganh qua|sang nganh|qua nganh|(muon|tinh|dinh|se|xin|co nen) (qua|sang))\b/;
const TARGET_CUE = /\b(muon hoc|muon theo|theo hoc|thi vao|thi nganh|vao nganh|hoc nganh|xet tuyen|dang ky)\b/;
/** Cụm chuyển ngành được ưu tiên: "Em học ngành A nhưng muốn chuyển sang B" -> đích là B */
const findCue = (norm) => norm.match(SWITCH_CUE) || norm.match(TARGET_CUE);

const detectDomain = (text, raw = '') => DOMAINS.find(d => d.re.test(text) || (d.raw && d.raw.test(raw))) || null;

/** Ngành đích (ưu tiên phần sau cụm "chuyển sang/muốn học...") và ngành hiện tại (phần trước) */
const detectDomains = (input) => {
  const decision = String(input || '').normalize('NFC');
  const norm = toAscii(decision);
  const m = findCue(norm);
  if (m) {
    const after = norm.slice(m.index + m[0].length);
    const before = norm.slice(0, m.index);
    // Câu gốc cắt theo cùng vị trí (toAscii giữ nguyên độ dài với chữ tiếng Việt dựng sẵn)
    return { target: detectDomain(after, decision.slice(m.index)) || detectDomain(norm, decision), current: detectDomain(before, decision.slice(0, m.index)) };
  }
  return { target: detectDomain(norm, decision), current: null };
};

const Q = (question, options) => ({ question, options });

/** Tên ngành đúng như người học viết: "ngành Quản trị - Luật, ..." -> "Quản trị - Luật" */
const majorPhrase = (segment) => {
  const m = String(segment || '').match(/ngành\s+(.+?)(?=\s*[,.;!?(]|\s+(đang|và|nhưng|vì|để|em|ở|tại|của|nên|thì|mà)(?=[\s,.;!?]|$)|$)/i);
  const name = m ? m[1].trim() : '';
  return name && name.split(/\s+/).length <= 8 ? name : '';
};

/** Tên ngành hiện tại / ngành đích để đặt vào câu hỏi (ưu tiên chữ người học viết, rồi tên nhóm) */
const majorNames = (decision) => {
  const norm = toAscii(decision);
  const m = findCue(norm);
  if (!m) return { current: majorPhrase(decision), target: '' };
  const cueEnd = m.index + m[0].length;
  const after = decision.slice(cueEnd);
  const directTarget = after.match(/^\s*(ngành\s+)?(.+?)(?=\s*[,.;!?(]|\s+(đang|và|nhưng|vì|để|em|ở|tại|của|nên|thì|mà)(?=[\s,.;!?]|$)|$)/i);
  const target = directTarget && directTarget[2].trim().split(/\s+/).length <= 8 ? directTarget[2].trim() : '';
  return { current: majorPhrase(decision.slice(0, m.index)), target };
};

const GROUPS = ['Kinh tế - Kinh doanh', 'Kỹ thuật - Công nghệ thông tin', 'Y - Dược - Sức khỏe', 'Xã hội - Ngôn ngữ - Luật - Sư phạm'];

const STAGE_QUESTION = () => Q('Em đang ở giai đoạn nào?', ['Học sinh lớp 10-11', 'Học sinh lớp 12', 'Sinh viên đại học/cao đẳng', 'Đã đi làm, muốn đổi hướng']);
const YEAR_QUESTION = () => Q('Em đang học năm mấy?', ['Năm 1', 'Năm 2', 'Năm 3', 'Năm 4 trở lên']);

/**
 * Câu hỏi làm rõ: TỐI ĐA 2 câu và CHỈ hỏi khi thông tin còn thiếu làm thay đổi kết quả.
 * Thông tin bắt buộc lấy từ Intent Profile (intent.missing): giai đoạn học, năm học, ngành đích, viết tắt mơ hồ.
 * Còn chỗ thì hỏi thêm 1 câu có giá trị cao nhất theo tình huống (cách chuyển ngành, điểm dự kiến...).
 * Không thiếu gì thì trả về [] (không làm phiền người dùng); phần còn lại được nói rõ trong câu "hệ thống hiểu".
 *
 * @param {string} input   mô tả của người học
 * @param {object} student kết quả extractHolisticStudentContext({decision}) (có student.intent)
 * @param {object} opts    { expectedScore, programId } từ form
 * @returns {{question: string, options: string[]}[]}
 */
const buildClarificationQuestions = (input, student = {}, opts = {}) => {
  const decision = String(input || '').normalize('NFC');
  const intent = student.intent || require('./intentProfile').buildIntent({ decision, expectedScore: opts.expectedScore });
  const { target } = detectDomains(decision);
  const names = majorNames(decision);
  const targetName = intent.targetMajor ? `ngành ${intent.targetMajor.name}` : names.target ? `ngành ${names.target}` : 'ngành mới';
  const qs = [];

  // 1. Thông tin bắt buộc còn thiếu
  for (const m of intent.missing) {
    if (m.field === 'stage') qs.push(STAGE_QUESTION());
    else if (m.field === 'study_year') qs.push(YEAR_QUESTION());
    else if (m.field === 'target_major' && m.ambiguous) qs.push(Q(`"${m.ambiguous}" trong mô tả của em là ngành nào?`, [...m.options, 'Ngành khác'].slice(0, 4)));
    else if (m.field === 'target_major' && !opts.programId) {
      qs.push(Q(m.mode === 'choose' ? 'Em đang nghiêng về nhóm ngành nào?' : 'Em muốn chuyển sang nhóm ngành nào?', target ? [...target.branches.slice(0, 3), 'Nhóm ngành khác'] : GROUPS));
    }
  }

  // 2. Một câu có giá trị cao theo tình huống (chỉ khi còn chỗ và khi câu trả lời thay đổi kết quả)
  if (qs.length < 2) {
    if (intent.questionType === 'switch' && intent.targetMajor) {
      qs.push(Q(`Em định chuyển sang ${targetName} theo cách nào?`, [
        'Chuyển ngành ngay trong trường đang học', 'Thi hoặc xét tuyển lại vào trường khác', 'Học song ngành / văn bằng 2, vẫn giữ ngành hiện tại', 'Chưa rõ, muốn so sánh các cách'
      ]));
    } else if (intent.questionType === 'career_change' && intent.targetMajor) {
      qs.push(Q('Em định chuyển hướng bằng cách nào?', ['Tự học / khóa ngắn hạn, vừa học vừa làm', 'Học văn bằng 2 hoặc liên thông', 'Nghỉ việc để học toàn thời gian', 'Chưa rõ, muốn so sánh']));
    } else if (intent.stage === 'THPT_ON_THI_DAI_HOC' && intent.stageKnown && !intent.hasScore && intent.targetMajor) {
      qs.push(Q('Điểm thi tốt nghiệp THPT em dự kiến (tổng 3 môn)?', ['Trên 26 điểm', '23-26 điểm', '19-23 điểm', 'Dưới 19 điểm / chưa ước lượng được']));
    }
  }
  return qs.slice(0, 2);
};

module.exports = { buildClarificationQuestions, STAGE_QUESTION, majorNames, detectDomains, detectDomain, toAscii, DOMAINS };
