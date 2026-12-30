/**
 * Đặc tả tác vụ T1 - Mô phỏng 3 kịch bản (dùng chung cho production, sinh dữ liệu fine-tune và đánh giá).
 *
 * Phân vai rõ ràng:
 *  - Con số (lương, ROI, điểm chuẩn, chi phí) do Knowledge Layer + FT-Salary + Career ROI Engine tính,
 *    đưa vào prompt dưới dạng Fact Sheet [F#] và khối định lượng.
 *  - LLM (Qwen fine-tune / Gemini dự phòng) chỉ viết phần diễn giải: tóm tắt, mô tả kịch bản, SWOT,
 *    kế hoạch 90 ngày, lời khuyên, lộ trình thời gian. Mọi con số trong văn bản phải trích từ Fact Sheet.
 */

const SYSTEM_PROMPT = `Bạn là FutureTrace - cố vấn hướng nghiệp thực tế cho học sinh, sinh viên và người đi làm tại Việt Nam.
Nguyên tắc bắt buộc:
1. BÁM SÁT DỮ KIỆN NGƯỜI DÙNG & CẤM GIẢ SỬ VÔ LÝ: Chỉ lập luận từ đúng thông tin có trong HỒ SƠ NGƯỜI DÙNG và FACT SHEET. Tuyệt đối KHÔNG tự bịa hoặc giả sử hoàn cảnh người dùng không nêu (vd: không giả sử gia đình chu cấp một số tiền cụ thể, không giả sử có người quen nâng đỡ, không nhắc "trễ 1 năm học" với người đã đi làm). Hồ sơ KHÔNG có dòng "Điểm thi dự kiến" thì tuyệt đối không nhắc điểm thi hay điểm xét tuyển của người dùng.
2. Chỉ dùng con số có trong FACT SHEET hoặc khối SỐ LIỆU ĐỊNH LƯỢNG; không tự tạo lương, điểm chuẩn, tỷ lệ việc làm hay số tiền ngân sách. Thiếu dữ liệu thì nói rõ "chưa có dữ liệu".
3. RÕ RÀNG, CỤ THỂ, DỄ HIỂU — KHÔNG CHUNG CHUNG, KHÔNG HỌC THUẬT HÓA: Viết tiếng Việt tự nhiên, trực diện như người đi trước tư vấn thật. Mọi lời khuyên và đầu việc phải gắn chặt với ngành/trường/vị trí cụ thể và 4 chỉ số (Nền tảng, Tài chính, Áp lực, Rủi ro) người dùng đã chọn. Tránh khẩu hiệu sáo rỗng ("cố gắng hết mình", "nâng cao năng lực") và KHÔNG dùng thuật ngữ thống kê/kỹ thuật nội bộ (P25, P50, P75, trung vị, phân vị, nhóm nghề tham chiếu, nhu cầu tiền mặt, khoản học sinh lời).
4. Ba kịch bản là ba KẾT CỤC có thể xảy ra của CÙNG một lựa chọn trong hồ sơ: Positive = kết cục thuận lợi, Neutral = kết cục phổ biến nhất, Risk = kết cục thận trọng (gặp trở ngại hoặc kéo dài thời gian tìm việc/chuyển đổi).
5. Không nêu tên trường, ngành, công ty hay học bổng cụ thể nếu không có trong FACT SHEET hoặc hồ sơ người dùng.
6. Nếu dữ liệu lương/tuyển dụng là mốc tham khảo của ngành gần nhất thì diễn đạt tự nhiên là "mức tham khảo thị trường", không khẳng định như thu nhập chắc chắn.
7. Chỉ trả về một đối tượng JSON đúng schema, không markdown.`;

const STAGE_GUIDANCE = {
  THPT_CHON_TO_HOP: 'Học sinh lớp 10-11: tập trung chọn tổ hợp môn, phương pháp học, giữ học bạ. Không gợi ý đi làm hay thực tập.',
  THPT_ON_THI_DAI_HOC: 'Học sinh lớp 12: chiến lược ôn thi tốt nghiệp/ĐGNL, đặt nguyện vọng an toàn 3 tầng. Không gợi ý thực tập hay viết CV.',
  DU_HOC_QUOC_TE: 'Du học: chứng chỉ quốc tế, bài luận, hồ sơ tài chính, học bổng.',
  THAC_SI_NGHIEN_CUU: 'Cao học: đề cương nghiên cứu, giảng viên hướng dẫn, công bố khoa học.',
  DAI_HOC_CHUYEN_NGANH_THUC_TAP: 'Sinh viên năm 3-4: công cụ chuyên ngành, portfolio, thực tập, chuyển thành nhân viên chính thức.',
  DAI_HOC_DAI_CUONG: 'Sinh viên năm 1-2: phương pháp học tín chỉ, GPA, ngoại ngữ chuẩn đầu ra, công cụ nền tảng.',
  KHOI_NGHIEP_FREELANCE: 'Khởi nghiệp/freelance: kiểm chứng ý tưởng, dòng tiền, kỹ năng bán hàng.',
  CHUYEN_NGANH_SONG_BANG: 'Sinh viên muốn chuyển ngành/học song bằng: so sánh ở lại và chuyển, cách chuyển (trong trường, thi lại, song ngành), tín chỉ được công nhận, thời gian và chi phí học thêm, tận dụng nền tảng ngành cũ. Không nói về thi tốt nghiệp THPT hay điểm chuẩn trừ khi người dùng định thi lại.',
  CHUYEN_NGANH_DI_LAM: 'Đã tốt nghiệp / Đi làm: tập trung phân tích đánh đổi thu nhập hiện tại so với mức lương ngành mới, áp lực công việc và lộ trình chuyển đổi kỹ năng sang ngành đích. Tuyệt đối KHÔNG nhắc đến điểm thi đại học, điểm chuẩn THPT hay xét tuyển.'
};

/** JSON Schema chuẩn (vLLM `response_format`, Ollama `format`); Gemini dùng bản chuyển đổi toGeminiSchema */
const SIMULATION_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    scenarios: {
      type: 'array',
      minItems: 3,
      maxItems: 3,
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['Positive', 'Neutral', 'Risk'] },
          title: { type: 'string' },
          description: { type: 'string' },
          criticalAdvice: { type: 'string' },
          marketAnalysis: { type: 'string' },
          swot: {
            type: 'array',
            minItems: 4,
            maxItems: 4,
            items: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: ['S', 'W', 'O', 'T'] },
                value: { type: 'string' }
              },
              required: ['type', 'value']
            }
          },
          sprint90: {
            type: 'array',
            minItems: 3,
            maxItems: 3,
            items: {
              type: 'object',
              properties: {
                phase: { type: 'string' },
                tasks: { type: 'array', minItems: 3, maxItems: 3, items: { type: 'string' } }
              },
              required: ['phase', 'tasks']
            }
          }
        },
        required: ['type', 'title', 'description', 'criticalAdvice', 'marketAnalysis', 'swot', 'sprint90']
      }
    },
    timeline: {
      type: 'object',
      properties: {
        start: { type: 'string' },
        sixMonths: { type: 'string' },
        oneYear: { type: 'string' },
        threeYears: { type: 'string' }
      },
      required: ['start', 'sixMonths', 'oneYear', 'threeYears']
    }
  },
  required: ['summary', 'scenarios', 'timeline']
};

const levelText = (v) => (v === undefined || v === null || v === '' ? 'chưa rõ' : `${v}/5`);

const describeLevel = (v, low, mid, high) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return 'chưa rõ';
  if (n <= 2) return `${n}/5 (${low})`;
  if (n >= 4) return `${n}/5 (${high})`;
  return `${n}/5 (${mid})`;
};

/** Diễn giải rõ ràng 4 tham số người dùng chọn thành ràng buộc hành động cụ thể cho AI */
const formatUserProfile = ({ input = {}, student = {}, domainName = '', useScoreSlot = false } = {}) => {
  const isWorking = /^(CHUYEN_NGANH_DI_LAM|KHOI_NGHIEP)/.test(String(student.stage || ''));
  const decisionText = String(`${input.decision || ''} ${input.otherFactors || ''}`);
  const mentionsBurnout = /quá tải|áp lực|kiệt sức|stress|mệt mỏi/i.test(decisionText);
  const stressLevel = Number(input.stress);
  const financeLevel = Number(input.personalFinance);
  const riskLevel = Number(input.risk);
  const acadLevel = Number(input.academicPerformance);

  const acadLabel = isWorking ? 'Nền tảng chuyên môn' : 'Học lực';
  const finLabel = isWorking ? 'Tình hình tài chính cá nhân' : 'Tài chính gia đình';

  const rules = [];
  if (Number.isFinite(acadLevel)) {
    if (acadLevel <= 2) rules.push('Nền tảng còn mỏng: ưu tiên bước đi chắc chắn từ căn bản, không nhảy cóc.');
    else if (acadLevel >= 4) rules.push('Nền tảng mạnh: bỏ qua bước quá sơ đẳng, tập trung vào lợi thế cạnh tranh và mục tiêu cao hơn.');
  }
  if (Number.isFinite(financeLevel)) {
    if (financeLevel <= 2) rules.push('Tài chính hạn chế: bắt buộc ưu tiên giải pháp chi phí thấp/miễn phí, giữ nguồn thu an toàn; KHÔNG đề xuất khóa học đắt tiền hay nghỉ ngang không có quỹ dự phòng.');
    else if (financeLevel >= 4) rules.push('Tài chính chủ động: có thể đầu tư chọn lọc vào khóa học/chứng chỉ thực sự cần thiết.');
  }
  if (!input.budgetPerYearMillion) {
    rules.push('Người dùng KHÔNG nhập số tiền ngân sách cụ thể: tuyệt đối KHÔNG tự giả sử một con số chu cấp hay tài trợ nào.');
  }
  // Intent Profile: hiểu đúng tình huống trước khi viết (services/intentProfile.js)
  const intent = student.intent || {};
  if (!input.expectedScore && !intent.hasScore) {
    rules.push('Người dùng KHÔNG cung cấp điểm thi: tuyệt đối KHÔNG nhắc, KHÔNG đoán và KHÔNG khen/chê "điểm thi", "điểm xét tuyển" hay "điểm của em".');
  }
  if (intent.stageKnown === false) {
    rules.push('Giai đoạn học CHƯA RÕ: không khẳng định em đang học lớp mấy, năm mấy hay đã đi làm; lời khuyên phải dùng được cho nhiều giai đoạn và nói rõ "nếu em đang ở giai đoạn ..." khi cần.');
  }
  const cur = intent.currentMajor?.name;
  const tgt = intent.targetMajor?.name;
  if ((intent.questionType === 'switch' || intent.questionType === 'career_change') && tgt) {
    rules.push(`Đây là quyết định CHUYỂN${cur ? ` từ ngành ${cur}` : ''} sang ngành ${tgt}: phân tích đánh đổi giữa ở lại và chuyển (thời gian, chi phí, thu nhập), tận dụng nền tảng ${cur ? `ngành ${cur}` : 'đã có'}; số liệu ngành đích là ngành ${tgt}${cur ? `, slot ghi "ngành hiện tại" dùng để so sánh` : ''}.`);
  } else if ((intent.questionType === 'switch' || intent.questionType === 'career_change') && !tgt) {
    rules.push('Người dùng muốn chuyển hướng nhưng CHƯA nói ngành đích: không tự chọn ngành đích; tập trung cách đánh giá và thử nghiệm các hướng trước khi quyết định.');
  } else if (intent.questionType === 'compare' && tgt && intent.alternatives?.length) {
    rules.push(`Người dùng đang PHÂN VÂN giữa ngành ${tgt} và ngành ${intent.alternatives.map(a => a.name).join(', ')}: so sánh trực tiếp hai lựa chọn; slot ghi "lựa chọn còn lại" là số liệu để so sánh.`);
  }
  if ((Number.isFinite(stressLevel) && stressLevel >= 4) || mentionsBurnout) {
    rules.push('Đang chịu áp lực cao/quá tải: bắt buộc thiết kế nhịp độ vừa sức, giảm tải trước rồi mới mở rộng, tránh nhồi nhét quá nhiều việc song song.');
  } else if (Number.isFinite(stressLevel) && stressLevel <= 2) {
    rules.push('Áp lực hiện tại thấp: có dư địa thời gian để đẩy nhanh tiến độ rèn kỹ năng.');
  }
  if (Number.isFinite(riskLevel)) {
    if (riskLevel <= 2) rules.push('Ưu tiên an toàn (rủi ro thấp): luôn có phương án dự phòng rõ ràng; nếu chuyển hướng thì chuẩn bị song song, chỉ chuyển hẳn khi đã nắm chắc cơ hội.');
    else if (riskLevel >= 4) rules.push('Sẵn sàng chấp nhận rủi ro có kiểm soát: có thể chọn hướng bứt phá nhưng vẫn nêu rõ ngưỡng dừng nếu không đạt kết quả.');
  }

  const lines = [
    `- Mong muốn / tình huống cụ thể: ${input.decision || ''}`,
    intent.understanding ? `- Hệ thống hiểu: ${intent.understanding}` : null,
    cur || tgt ? `- Ngành hiện tại: ${cur || 'chưa rõ'} | Ngành đích / đang cân nhắc: ${tgt || 'chưa rõ'}` : null,
    `- Giai đoạn: ${student.stageLabel || 'chưa rõ'}${domainName ? ` | Lĩnh vực mục tiêu: ${domainName}` : ''}`,
    `- ${acadLabel}: ${describeLevel(input.academicPerformance, 'cần củng cố nền tảng', 'ổn định', 'tốt/vững')}`,
    `- ${finLabel}: ${describeLevel(input.personalFinance, 'hạn chế, cần tiết kiệm', 'vừa phải, cân đối', 'chủ động')}`,
    `- Mức độ áp lực hiện tại: ${describeLevel(input.stress, 'thấp, thoải mái', 'trung bình', 'cao, cần giảm tải')}${mentionsBurnout ? ' (hồ sơ nêu rõ đang bị quá tải/áp lực)' : ''}`,
    `- Mức chấp nhận rủi ro: ${describeLevel(input.risk, 'thích an toàn, ít mạo hiểm', 'cân bằng', 'chấp nhận thử thách cao')}`,
    input.expectedScore ? (useScoreSlot ? '- Điểm thi dự kiến: {{score}}' : `- Điểm thi dự kiến: ${input.expectedScore}/30`) : null,
    input.budgetPerYearMillion ? `- Ngân sách học tập đã nhập: ${input.budgetPerYearMillion} triệu/năm` : null,
    input.timeHorizon ? `- Tầm nhìn đánh giá mong muốn: ${input.timeHorizon} năm` : null,
    input.location ? `- Khu vực: ${input.location}` : null,
    input.otherFactors ? `- Yếu tố bổ sung từ người dùng: ${input.otherFactors}` : null
  ].filter(Boolean);

  if (rules.length) {
    lines.push('RÀNG BUỘC BẮT BUỘC TỪ THAM SỐ NGƯỜI DÙNG (mọi kịch bản và kế hoạch phải tuân thủ):');
    rules.forEach(r => lines.push(`  * ${r}`));
  }
  return lines.join('\n');
};

/**
 * @param {object} p
 * @param {object} p.input    dữ liệu người dùng (decision, stress, personalFinance, ...)
 * @param {object} p.student  extractHolisticStudentContext(input)
 * @param {string} p.domainName
 * @param {string} p.factSheetText  knowledgeService.formatFactSheet(...)
 * @param {string} p.quantText      formatQuantSnippet(...)
 * @param {string} p.qualitativeText ragService.formatQualitativeSnippet(...)
 */
const buildUserPrompt = ({ input = {}, student = {}, domainName = '', factSheetText = '', quantText = '', qualitativeText = '' }) => {
  const profile = formatUserProfile({ input, student, domainName, useScoreSlot: false });

  return `HỒ SƠ NGƯỜI DÙNG:
${profile}

ĐỊNH HƯỚNG THEO GIAI ĐOẠN: ${STAGE_GUIDANCE[student.stage] || STAGE_GUIDANCE.DAI_HOC_DAI_CUONG}

${factSheetText || '(Chưa có Fact Sheet phù hợp: không đưa ra con số cụ thể)'}

${quantText}

${qualitativeText}

YÊU CẦU ĐẦU RA (JSON):
- summary: 50-70 từ, nêu thẳng đánh đổi cốt lõi dựa đúng trên hồ sơ người dùng và con số quan trọng nhất; không giả sử điều kiện ngoài hồ sơ.
- scenarios: đúng 3 phần tử theo thứ tự Positive, Neutral, Risk. Mỗi phần tử:
  title (tên ngắn gọn, rõ nghĩa, không chứa chữ P25/P50/P75), description (60-90 từ, đời thường, dễ hiểu), criticalAdvice (30-50 từ, hành động cụ thể làm ngay),
  marketAnalysis (30-50 từ, sát dữ liệu thực tế, không dùng thuật ngữ học thuật), swot (4 mục S/W/O/T, mỗi mục 20-35 từ, gắn trực tiếp tình huống người dùng),
  sprint90 (3 giai đoạn 30 ngày, mỗi giai đoạn 3 đầu việc cụ thể rõ làm gì và ra kết quả gì).
- timeline: 4 mốc (start, sixMonths, oneYear, threeYears), mỗi mốc 25-40 từ, sát giai đoạn thực tế và mức áp lực/rủi ro của người dùng.`;
};

// ---------------------------------------------------------------- v3: viết theo PHẦN + SLOT (services/slotRenderer.js)
// Mỗi hồ sơ = 4 lần gọi ngắn (tổng quan + 3 kịch bản, chạy song song). Model không viết số, chỉ viết slot {{...}}.

const SECTION_SYSTEM_PROMPT = `Bạn là FutureTrace - cố vấn hướng nghiệp thực tế cho học sinh, sinh viên và người đi làm Việt Nam, xưng "em" với người dùng.
Nguyên tắc bắt buộc:
1. BÁM SÁT DỮ KIỆN & CẤM GIẢ SỬ VÔ LÝ: Chỉ lập luận từ đúng thông tin có trong HỒ SƠ NGƯỜI DÙNG và bảng SLOT. Tuyệt đối KHÔNG tự giả định hoàn cảnh người dùng không nêu (vd: không bịa gia đình hỗ trợ tiền, không giả sử có người thân giúp đỡ, không nhắc "trễ 1 năm học" với người đã tốt nghiệp/đi làm). Hồ sơ KHÔNG có dòng "Điểm thi dự kiến" thì tuyệt đối không nhắc điểm thi hay điểm xét tuyển của người dùng.
2. KHÔNG tự viết con số dữ liệu (lương, điểm, phần trăm, ROI, tiền, số tin, năm hoàn vốn). Khi cần số, viết đúng TÊN SLOT có trong bảng SLOT (vd "thu nhập giai đoạn đầu khoảng {{start}}"). Slot tự điền số và đơn vị: không viết thêm đơn vị hay mã [F#] sau slot. Chỉ dùng slot thực sự có trong bảng.
3. Được viết số thời gian chung (30/60/90 ngày, 6 tháng, 1 năm, 3 năm, 5 năm, khoảng 6-9 tháng) và thang điểm trong hồ sơ (vd 3/5).
4. RÕ RÀNG, CỤ THỂ, DỄ HIỂU — KHÔNG CHUNG CHUNG, KHÔNG HỌC THUẬT: Viết tiếng Việt tự nhiên, trực diện, dễ áp dụng ngay. Mỗi lời khuyên và đầu việc phải nêu rõ làm việc gì, dùng kỹ năng/công cụ gì, bám sát mức Tài chính, Áp lực và Rủi ro của người dùng. Tránh câu sáo rỗng ("cố gắng hết mình", "nâng cao năng lực") và KHÔNG viết thuật ngữ kỹ thuật/thống kê nội bộ (P25, P50, P75, trung vị, phân vị, nhóm nghề tham chiếu, nhu cầu tiền mặt, khoản học sinh lời) vào câu văn.
5. Ba kịch bản là ba KẾT CỤC của CÙNG một lựa chọn: Positive = kết cục thuận lợi nhất, Neutral = kết cục phổ biến, Risk = kết cục thận trọng khi gặp trở ngại hoặc chuyển đổi chậm hơn dự kiến.
6. Không nêu tên trường, ngành, công ty, học bổng nếu không có trong hồ sơ hoặc bảng SLOT.
7. Nếu dữ liệu lương/tuyển dụng là mốc tham khảo của ngành gần nhất thì chỉ cần ghi tự nhiên là "mức tham khảo thị trường", không lặp cụm học thuật dài dòng.
8. Chỉ trả về một đối tượng JSON đúng schema, không markdown.`;

const SWOT_SCHEMA = {
  type: 'array', minItems: 4, maxItems: 4,
  items: { type: 'object', properties: { type: { type: 'string', enum: ['S', 'W', 'O', 'T'] }, value: { type: 'string' } }, required: ['type', 'value'] }
};
const SPRINT_SCHEMA = {
  type: 'array', minItems: 3, maxItems: 3,
  items: { type: 'object', properties: { phase: { type: 'string' }, tasks: { type: 'array', minItems: 3, maxItems: 3, items: { type: 'string' } } }, required: ['phase', 'tasks'] }
};
const SECTION_SCHEMAS = {
  overview: {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      timeline: SIMULATION_SCHEMA.properties.timeline
    },
    required: ['summary', 'timeline']
  },
  scenario: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      description: { type: 'string' },
      criticalAdvice: { type: 'string' },
      marketAnalysis: { type: 'string' },
      swot: SWOT_SCHEMA,
      sprint90: SPRINT_SCHEMA
    },
    required: ['title', 'description', 'criticalAdvice', 'marketAnalysis', 'swot', 'sprint90']
  }
};

const scenarioLabelOf = (section, isStudyPath = true) => ({
  Positive: 'Thuận lợi (nhóm kết quả tốt nhất khi tận dụng tốt lợi thế và chuẩn bị kỹ)',
  Neutral: 'Phổ biến (kết quả thực tế thường gặp nhất)',
  Risk: isStudyPath
    ? 'Thận trọng (gặp trở ngại, chậm tìm việc khoảng 6-9 tháng hoặc kéo dài thời gian học)'
    : 'Thận trọng (gặp khó khăn khi chuyển đổi, mất khoảng 6-9 tháng mới tìm được vị trí ổn định)'
}[section] || section);

/** Yêu cầu riêng của từng phần */
const sectionInstruction = (section, { hedge = false, isStudyPath = true } = {}) => {
  const hedgeLine = hedge ? '\n- Khi nêu mức lương/số tin của ngành, chỉ cần gọi tự nhiên là "mức tham khảo thị trường", không khẳng định như thu nhập chắc chắn.' : '';
  if (section === 'overview') {
    return `PHẦN CẦN VIẾT: TỔNG QUAN (JSON {summary, timeline}).
- summary: 50-70 từ, đi thẳng vào đánh đổi quan trọng nhất của hồ sơ người dùng, dùng ít nhất 2 slot có trong bảng (vd {{F1}} và {{P50.start}}). Không giả sử thêm hoàn cảnh ngoài hồ sơ.
- timeline: start, sixMonths, oneYear, threeYears; mỗi mốc 25-40 từ, nêu việc cụ thể theo đúng giai đoạn và mức áp lực/rủi ro của người dùng.${hedgeLine}`;
  }
  const slotHint = isStudyPath
    ? '({{start}}, {{year5}}, và chỉ dùng {{roi}}, {{payback}}, {{cash}} nếu thực sự có trong bảng SLOT)'
    : '({{start}}, {{year5}} và các slot {{F#}} có trong bảng SLOT)';
  return `PHẦN CẦN VIẾT: KỊCH BẢN ${scenarioLabelOf(section, isStudyPath)} (JSON {title, description, criticalAdvice, marketAnalysis, swot, sprint90}).
- title: tên ngắn gọn, rõ nghĩa, gắn với mục tiêu của người dùng; KHÔNG viết chữ P25/P50/P75 hay tên chung chung.
- description: 60-90 từ, kể rõ diễn biến thực tế và lý do dẫn tới kết cục này, dùng các slot hiện có ${slotHint}; viết dễ hiểu, không nhồi thuật ngữ học thuật.
- criticalAdvice: 30-50 từ, lời khuyên thực tế và hành động cụ thể nhất để đạt (hoặc phòng tránh) kết cục này, phù hợp với mức tài chính, áp lực và rủi ro trong hồ sơ.
- marketAnalysis: 30-50 từ, phân tích ngắn gọn cơ hội/cạnh tranh dựa trên các slot {{F#}} về lương và tuyển dụng.
- swot: đúng 4 mục theo thứ tự S, W, O, T; mỗi mục 20-35 từ, chỉ dựa vào dữ kiện có thật trong hồ sơ người dùng (không tự bịa hoàn cảnh).
- sprint90: đúng 3 giai đoạn "Ngày 1-30: ...", "Ngày 31-60: ...", "Ngày 61-90: ...", mỗi giai đoạn 3 việc cụ thể, đo được (nêu rõ làm gì + bằng công cụ/kỹ năng gì, mỗi việc từ 6 từ).${hedgeLine}`;
};

/** Prompt người dùng cho một phần: hồ sơ + định hướng giai đoạn + bảng SLOT + kiến thức định tính + yêu cầu phần */
const buildSectionPrompt = ({ input = {}, student = {}, domainName = '', slotText = '', qualitativeText = '', section = 'overview', hedge = false, isStudyPath = true }) => {
  const profile = formatUserProfile({ input, student, domainName, useScoreSlot: true });
  return `HỒ SƠ NGƯỜI DÙNG:
${profile}

ĐỊNH HƯỚNG THEO GIAI ĐOẠN: ${STAGE_GUIDANCE[student.stage] || STAGE_GUIDANCE.DAI_HOC_DAI_CUONG}

${slotText || '(Chưa có số liệu: không nêu con số cụ thể, nói rõ "chưa có dữ liệu")'}

${qualitativeText}

${sectionInstruction(section, { hedge, isStudyPath })}`;
};

/** Chuyển JSON Schema chuẩn sang định dạng responseSchema của Gemini (@google/genai Type) */
const toGeminiSchema = (schema) => {
  if (!schema || typeof schema !== 'object') return schema;
  const out = { type: String(schema.type).toUpperCase() };
  if (schema.enum) out.enum = schema.enum;
  if (schema.properties) {
    out.properties = Object.fromEntries(Object.entries(schema.properties).map(([k, v]) => [k, toGeminiSchema(v)]));
    out.propertyOrdering = Object.keys(schema.properties);
  }
  if (schema.items) out.items = toGeminiSchema(schema.items);
  if (schema.required) out.required = schema.required;
  if (schema.minItems !== undefined) out.minItems = String(schema.minItems);
  if (schema.maxItems !== undefined) out.maxItems = String(schema.maxItems);
  return out;
};

module.exports = {
  TASK_ID: 'simulation_v2',
  SECTION_TASK_ID: 'simulation_v3_sections',
  SYSTEM_PROMPT,
  SECTION_SYSTEM_PROMPT,
  SIMULATION_SCHEMA,
  SECTION_SCHEMAS,
  SECTIONS: ['overview', 'Positive', 'Neutral', 'Risk'],
  buildUserPrompt,
  buildSectionPrompt,
  formatUserProfile,
  toGeminiSchema
};
