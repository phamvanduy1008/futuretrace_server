/**
 * Slot Renderer: LLM không viết con số, chỉ viết slot {{...}}; code điền số thật từ Fact Sheet và FT-Salary/ROI.
 * Nhờ vậy số liệu trong văn bản đúng theo thiết kế (không thể bịa), trích dẫn [F#] luôn trỏ đúng mã có thật,
 * và model nhỏ không phải chép lại chuỗi số dài (nguyên nhân chính gây lặp và cắt cụt ở bản 3B).
 *
 * Slot hợp lệ:
 *   {{F2}}            giá trị fact kèm đơn vị và mã: "12,4 triệu/tháng [F2]"
 *   {{F2.range}}      khoảng của fact: "10-15 triệu/tháng [F2]"; {{F2.low}} / {{F2.high}} cận dưới / cận trên
 *   {{P50.start}}     lương khởi điểm của kịch bản (P75 = Positive, P50 = Neutral, P25 = Risk)
 *   {{P50.year5}} {{P50.roi}} {{P50.payback}} {{P50.cash}} {{P50.family}} {{P50.gap}}
 *   {{start}} ...     dạng rút gọn trong phần viết riêng một kịch bản: tự hiểu là kịch bản đang viết
 *   {{growth}}        tăng lương danh nghĩa ngành mỗi năm, {{period}} giai đoạn đo
 *   {{score}}         điểm thi dự kiến người dùng nhập
 */

const SCENARIO_KEY = { P75: 'Positive', P50: 'Neutral', P25: 'Risk' };
const PCT_OF = { Positive: 'P75', Neutral: 'P50', Risk: 'P25' };
const QUANT_FIELDS = ['start', 'year5', 'roi', 'payback', 'cash', 'family', 'gap'];
const SLOT_RE = /\{\{\s*([A-Za-z0-9_.]+)\s*\}\}/g;

/** Số kiểu Việt: 12.4 -> "12,4"; số nguyên giữ nguyên; âm dùng dấu "-" liền số */
const vn = (n) => {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '';
  const r = Math.round(n * 100) / 100;
  return String(r).replace('.', ',');
};

const UNIT_TEXT = { 'điểm/30': 'điểm', 'triệu/tháng': 'triệu/tháng', tin: 'tin tuyển dụng', '%': '%', 'triệu VNĐ': 'triệu đồng' };
const withUnit = (v, unit) => {
  const u = UNIT_TEXT[unit] ?? unit ?? '';
  if (!u) return vn(v);
  return u === '%' ? `${vn(v)}%` : `${vn(v)} ${u}`;
};

/**
 * @param {object} prep  kết quả simulationRunner.prepare (factSheet, quant, cleanData)
 * @returns {{slots: Map<string,{text:string, value:number|null, desc:string}>, lensYears:number}}
 */
const buildSlots = (prep) => {
  const slots = new Map();
  const add = (key, text, value, desc) => { if (text) slots.set(key, { text, value, desc }); };

  for (const f of prep.factSheet?.facts || []) {
    if (typeof f.value !== 'number') continue;
    add(f.id, `${withUnit(f.value, f.unit)} [${f.id}]`, f.value, f.label);
    if (Array.isArray(f.range) && f.range.length === 2) {
      const u = UNIT_TEXT[f.unit] ?? f.unit ?? '';
      const rangeText = u === '%' ? `${vn(f.range[0])}-${vn(f.range[1])}%` : `${vn(f.range[0])}-${vn(f.range[1])} ${u}`.trim();
      add(`${f.id}.range`, `${rangeText} [${f.id}]`, null, `khoảng phổ biến của ${f.id}`);
      add(`${f.id}.low`, `${withUnit(f.range[0], f.unit)} [${f.id}]`, f.range[0], `mức thấp phổ biến của ${f.id}`);
      add(`${f.id}.high`, `${withUnit(f.range[1], f.unit)} [${f.id}]`, f.range[1], `mức cao phổ biến của ${f.id}`);
    }
  }

  const q = prep.quant;
  const lens = q?.assumptions?.lensYears || 20;
  const studyYears = q?.assumptions?.stageTiming?.studyYears ?? 1;
  const isStudyPath = studyYears > 0;
  const hasExplicitBudget = Number(prep.cleanData?.budgetPerYearMillion) > 0;
  const userSalaryFact = (prep.factSheet?.facts || []).find(f => f.kind === 'user_salary' && typeof f.value === 'number');

  for (const [pct, type] of Object.entries(SCENARIO_KEY)) {
    const s = q?.scenarios?.[type];
    if (!s) continue;
    const label = { P75: 'Kịch bản thuận lợi', P50: 'Kịch bản phổ biến', P25: 'Kịch bản thận trọng' }[pct];
    add(`${pct}.start`, `${vn(s.salary?.startMonthlyMillion)} triệu/tháng`, s.salary?.startMonthlyMillion, `${label}: thu nhập giai đoạn đầu ước tính`);
    add(`${pct}.year5`, `${vn(s.salary?.year5MonthlyMillion)} triệu/tháng`, s.salary?.year5MonthlyMillion, `${label}: thu nhập ước tính sau 5 năm`);
    if (isStudyPath) {
      if (s.roi) {
        const roiPct = Math.round(s.roi.ratio * 100);
        add(`${pct}.roi`, `${roiPct}%`, roiPct, `${label}: hiệu quả đầu tư học tập dài hạn (${lens} năm)`);
        add(`${pct}.payback`, s.roi.paybackYearFromNow ? `năm thứ ${s.roi.paybackYearFromNow}` : `sau hơn ${lens} năm`,
          s.roi.paybackYearFromNow || null, `${label}: thời gian ước tính thu hồi chi phí học`);
      }
      const a = s.affordability;
      if (a && a.cashNeedPerYearMillion > 0) {
        add(`${pct}.cash`, `${vn(a.cashNeedPerYearMillion)} triệu/năm`, a.cashNeedPerYearMillion, `${label}: chi phí học và sinh hoạt ước tính mỗi năm`);
        if (hasExplicitBudget) {
          add(`${pct}.family`, `${vn(a.familyCapacityPerYearMillion)} triệu/năm`, a.familyCapacityPerYearMillion, `${label}: ngân sách học tập người dùng nhập`);
          if (!a.affordable && a.gapPerYearMillion > 0) {
            add(`${pct}.gap`, `${vn(a.gapPerYearMillion)} triệu/năm`, a.gapPerYearMillion, `${label}: phần chi phí còn thiếu mỗi năm so với ngân sách đã nhập`);
          }
        }
      }
    }
  }
  if (typeof q?.market?.salaryGrowthPercentPerYear === 'number') {
    add('growth', `${vn(q.market.salaryGrowthPercentPerYear)}%/năm`, q.market.salaryGrowthPercentPerYear, 'tốc độ tăng lương ngành mỗi năm');
    if (Array.isArray(q.market.period)) add('period', q.market.period.join('-'), null, 'giai đoạn thống kê');
  }
  const score = prep.cleanData?.expectedScore;
  if (typeof score === 'number') add('score', `${vn(score)} điểm`, score, 'điểm thi dự kiến của người học');

  // Kết luận định tính do code tính sẵn (chỉ dựa trên dữ kiện thực, không bịa con số ngân sách hay ROI học tập cho người đã đi làm)
  const verdicts = {};
  const financeLevel = Number(prep.cleanData?.personalFinance);
  for (const [pct, type] of Object.entries(SCENARIO_KEY)) {
    const s = q?.scenarios?.[type];
    if (!s) continue;
    if (!isStudyPath) {
      const startSal = s.salary?.startMonthlyMillion;
      const y5Sal = s.salary?.year5MonthlyMillion;
      if (userSalaryFact && typeof startSal === 'number') {
        const cmpStart = startSal < userSalaryFact.value - 0.5
          ? `thu nhập giai đoạn đầu ở hướng mới ({{${pct}.start}}) thấp hơn mức hiện tại ({{${userSalaryFact.id}}}), cần tính kỹ khoản dự phòng trước khi đổi việc`
          : startSal > userSalaryFact.value + 0.5
            ? `thu nhập giai đoạn đầu ở hướng mới ({{${pct}.start}}) có thể cao hơn mức hiện tại ({{${userSalaryFact.id}}}) nếu tận dụng tốt lợi thế sẵn có`
            : `thu nhập giai đoạn đầu ở hướng mới ({{${pct}.start}}) tương đương mức hiện tại ({{${userSalaryFact.id}}})`;
        const cmpY5 = typeof y5Sal === 'number' && y5Sal > userSalaryFact.value + 0.5
          ? `sau 5 năm có tiềm năng đạt {{${pct}.year5}}`
          : `sau 5 năm ước tính khoảng {{${pct}.year5}}`;
        verdicts[pct] = `${cmpStart}; ${cmpY5}`;
      }
      continue;
    }
    const a = s.affordability;
    let money = null;
    if (a && hasExplicitBudget) {
      money = a.affordable
        ? 'ngân sách đã nhập đủ trang trải chi phí học và sinh hoạt ước tính'
        : `ngân sách đã nhập chưa đủ chi phí học và sinh hoạt, thiếu khoảng {{${pct}.gap}}`;
    } else if (Number.isFinite(financeLevel)) {
      if (financeLevel <= 2) money = 'tài chính ở mức hạn chế, cần ưu tiên học bổng, trường công hoặc kế hoạch giảm chi phí';
      else if (financeLevel >= 4) money = 'tài chính khá chủ động cho chi phí học tập';
    }
    const roiPct = s.roi ? Math.round(s.roi.ratio * 100) : null;
    const roi = roiPct === null ? null : roiPct < 0 ? 'chi phí bỏ ra lớn hơn phần thu nhập tăng thêm trong dài hạn' : roiPct < 50 ? 'hiệu quả tài chính dài hạn ở mức vừa phải' : 'hiệu quả tài chính dài hạn khả quan';
    const payback = s.roi ? (s.roi.paybackYearFromNow ? `ước tính thu hồi chi phí học vào {{${pct}.payback}}` : `chưa thu hồi hết chi phí trong ${lens} năm`) : null;
    verdicts[pct] = [money, roi, payback].filter(Boolean).join('; ');
  }
  return { slots, lensYears: lens, verdicts, isStudyPath };
};

/** Khóa đầy đủ của slot (giải {{start}} thành {{P50.start}} khi đang viết kịch bản Neutral) */
const resolveKey = (key, scenarioType) => {
  if (QUANT_FIELDS.includes(key) && scenarioType) return `${PCT_OF[scenarioType]}.${key}`;
  return key;
};

/** Điền slot vào một chuỗi; trả về văn bản và danh sách slot không tồn tại */
const renderText = (text, { slots }, scenarioType = null) => {
  if (typeof text !== 'string') return { text, unknown: [], used: [] };
  const unknown = [];
  const used = [];
  let out = '';
  let last = 0;
  const re = new RegExp(SLOT_RE.source, 'g');
  let m;
  while ((m = re.exec(text))) {
    out += text.slice(last, m.index);
    last = re.lastIndex;
    const full = resolveKey(m[1], scenarioType);
    const slot = slots.get(full);
    if (!slot) { unknown.push(m[1]); out += m[0]; continue; }
    used.push(full);
    // Viết tự nhiên "{{F4}} tin tuyển dụng", "{{start}} triệu/tháng": slot đã có đơn vị nên nuốt phần đơn vị lặp ngay sau
    const unit = slot.text.replace(/^-?[\d,]+(?:-[\d,]+)?\s*/, '').replace(/\s*\[F\d+\]$/, '').trim();
    if (unit && /^[-\d]/.test(slot.text)) {
      const firstWord = unit.split(/[\s/]/)[0];
      const rest = text.slice(last);
      const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
      const dup = [unit, firstWord].filter(Boolean)
        .map(u => rest.match(new RegExp(`^\\s*${esc(u)}(?![\\p{L}\\d])`, 'u')))
        .find(Boolean);
      if (dup) last += dup[0].length;
    }
    out += slot.text;
  }
  out += text.slice(last);
  // Mã [F#] đã nằm trong slot: bỏ mã trùng và cụm đơn vị lặp tự nhiên ("7,7%/năm mỗi năm", "5784 tin tuyển dụng đăng")
  const cleaned = out
    .replace(/(\[F\d+\])\s*\1/g, '$1')
    .replace(/(%\/năm(?:\s*\[F\d+\])?)\s+(?:mỗi năm|\/năm)\b/gi, '$1')
    .replace(/(triệu\/tháng(?:\s*\[F\d+\])?)\s+(?:mỗi tháng|\/tháng|1 tháng)\b/gi, '$1')
    .replace(/(triệu\/năm(?:\s*\[F\d+\])?)\s+(?:mỗi năm|\/năm)\b/gi, '$1')
    .replace(/(tin tuyển dụng(?:\s*\[F\d+\])?)\s+(?:đăng|tuyển dụng)\b/gi, '$1');
  return { text: cleaned, unknown, used };
};

/** Điền slot cho mọi chuỗi trong JSON (giữ nguyên cấu trúc) */
const renderJson = (json, ctx, scenarioType = null) => {
  const unknown = [];
  const used = [];
  const walk = (v) => {
    if (typeof v === 'string') {
      const r = renderText(v, ctx, scenarioType);
      unknown.push(...r.unknown);
      used.push(...r.used);
      return r.text;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'type' ? x : walk(x)]));
    return v;
  };
  return { json: walk(json), unknown, used };
};

/** Bảng slot cho prompt: model thấy giá trị để lập luận nhưng phải viết tên slot */
const describeSlots = ({ slots, verdicts }, { scenarioType = null } = {}) => {
  const lines = ['=== [SLOT SỐ LIỆU - KHÔNG TỰ VIẾT CON SỐ; VIẾT TÊN SLOT, HỆ THỐNG TỰ ĐIỀN SỐ] ==='];
  for (const [key, s] of slots) {
    lines.push(`{{${key}}} = ${s.text} | ${s.desc}`);
  }
  if (scenarioType) {
    const pct = PCT_OF[scenarioType];
    const available = QUANT_FIELDS.filter(f => slots.has(`${pct}.${f}`));
    if (available.length) {
      lines.push(`Trong phần này (kịch bản ${scenarioType}), chỉ dùng các slot rút gọn hiện có: ${available.map(f => `{{${f}}}`).join(', ')} (ứng với ${pct}). Không gọi slot không có trong danh sách.`);
    }
  }
  lines.push('Slot đã có sẵn đơn vị (triệu/tháng, điểm, %, tin...): KHÔNG viết thêm đơn vị hay mã [F#] sau slot. Không dùng thuật ngữ P25/P50/P75/trung vị/phân vị trong câu văn.');
  const v = verdicts || {};
  const labelOf = { P75: 'Kịch bản thuận lợi', P50: 'Kịch bản phổ biến', P25: 'Kịch bản thận trọng' };
  const order = scenarioType ? [PCT_OF[scenarioType]] : ['P75', 'P50', 'P25'];
  const vl = order.filter(p => v[p]).map(p => `- ${labelOf[p]}: ${v[p]}`);
  if (vl.length) lines.push('NHẬN ĐỊNH TÀI CHÍNH ĐÃ KIỂM CHỨNG (bám đúng nhận định này, không tự suy diễn thêm số tiền không có trong hồ sơ):', ...vl);
  return lines.join('\n');
};

const listSlots = (text) => [...String(text || '').matchAll(SLOT_RE)].map(m => m[1]);

module.exports = { buildSlots, renderText, renderJson, describeSlots, resolveKey, listSlots, vn, SLOT_RE, PCT_OF, SCENARIO_KEY, QUANT_FIELDS };
