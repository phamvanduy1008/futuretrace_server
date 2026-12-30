/**
 * Test LLM Gateway khi GPU nguội và khi provider chính lỗi (provider giả, không gọi mạng ngoài).
 */
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

process.env.GEMINI_API_KEYS = 'fake';
process.env.LLM_ORDER = 'modal,gemini';
process.env.LLM_COLD_GRACE_MS = '80';
process.env.LLM_FIRST_TOKEN_WARM_MS = '80';
process.env.MODAL_SCALEDOWN_MS = '1200000';

const gateway = require('../services/llmGateway');
const { CircuitBreaker } = gateway;

let health; // 'up' | 'booting'
let bootDelayMs;
let modalMode; // 'ok' | 'hang'
let modalCalls;
const warn = console.warn;
const log = console.log;

const server = http.createServer((req, res) => {
  if (health === 'up') return res.end('ok');
  setTimeout(() => { health = 'up'; res.end('ok'); }, bootDelayMs);
});

gateway._providers.modal = async function* ({ signal }) {
  modalCalls++;
  if (modalMode === 'hang') {
    await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  }
  yield { text: 'modal' };
};
gateway._providers.gemini = async function* () { yield { text: 'gemini', model: 'fake' }; };

const breaker = gateway._breakers.modal;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
/** Đưa gateway về trạng thái "chưa biết GPU có chạy không" bằng một lần gọi không ra chữ */
const makeCold = async () => {
  if (!gateway.status().modal.warm) return;
  modalMode = 'hang';
  await gateway.generate({ prompt: 'x' });
};

before(async () => {
  console.warn = () => {};
  console.log = () => {};
  await new Promise(r => server.listen(0, r));
  process.env.MODAL_LLM_URL = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  console.warn = warn;
  console.log = log;
  server.closeAllConnections();
  server.close();
});
beforeEach(async () => {
  await makeCold();
  Object.assign(breaker, { state: 'closed', failures: [], openedAt: 0, probe: null });
  Object.assign(gateway._breakers.gemini, { state: 'closed', failures: [], openedAt: 0, probe: null });
  health = 'up';
  bootDelayMs = 0;
  modalMode = 'ok';
  modalCalls = 0;
});

test('GPU đang chạy nhưng gateway vừa khởi động lại: hỏi health rồi vẫn dùng model chính', async () => {
  const r = await gateway.generate({ prompt: 'x' });
  assert.equal(r.provider, 'modal');
});

test('GPU nguội: chuyển Gemini ngay, không tính lỗi; GPU lên thì yêu cầu sau dùng model chính', async () => {
  health = 'booting';
  bootDelayMs = 250;
  const t0 = Date.now();
  const r = await gateway.generate({ prompt: 'x' });
  assert.equal(r.provider, 'gemini');
  assert.deepEqual(r.attempts[0], { provider: 'modal', skipped: 'warming_up' });
  assert.ok(Date.now() - t0 < 230, 'không chờ GPU khởi động xong');
  assert.equal(modalCalls, 0);
  assert.equal(breaker.failures.length, 0);
  await sleep(300);
  assert.equal((await gateway.generate({ prompt: 'x' })).provider, 'modal');
});

test('GPU sắp khởi động xong: mô phỏng chờ thêm để dùng model chính, tác vụ khác thì không', async () => {
  process.env.LLM_COLD_START_MS = '300';
  process.env.LLM_COLD_MAX_WAIT_MS = '250';
  try {
    health = 'booting';
    bootDelayMs = 300;
    gateway.warmup();
    await sleep(100); // còn khoảng 200 ms: lâu hơn mức chờ thường (80 ms) nhưng trong mức chờ thêm
    const [sim, other] = await Promise.all([
      gateway.generate({ prompt: 'x', preferModal: true }),
      gateway.generate({ prompt: 'x' })
    ]);
    assert.equal(sim.provider, 'modal');
    assert.equal(other.provider, 'gemini');
  } finally {
    delete process.env.LLM_COLD_START_MS;
    delete process.env.LLM_COLD_MAX_WAIT_MS;
  }
});

test('GPU nguội, người dùng hủy khi đang chờ: báo CANCELLED, không gọi provider nào', async () => {
  health = 'booting';
  bootDelayMs = 150;
  const c = new AbortController();
  setTimeout(() => c.abort(), 10);
  await assert.rejects(gateway.generate({ prompt: 'x', signal: c.signal }), { type: 'CANCELLED' });
  await sleep(200);
});

test('4 lời gọi song song của một mô phỏng cùng lỗi: chỉ tính 1 lỗi; 3 yêu cầu lỗi mới ngắt mạch', async () => {
  modalMode = 'hang';
  for (let i = 1; i <= 3; i++) {
    const group = Symbol('sim');
    const rs = await Promise.all([1, 2, 3, 4].map(() => gateway.generate({ prompt: 'x', group })));
    assert.ok(rs.every(r => r.provider === 'gemini'));
    assert.equal(breaker.state, i < 3 ? 'closed' : 'open');
  }
});

test('half-open: chỉ một yêu cầu được thử; hủy thì nhường lượt; thành công thì đóng mạch', () => {
  const b = new CircuitBreaker('t', { failureThreshold: 1, cooldownMs: 0 });
  b.failure(new Error('x'));
  assert.equal(b.canRequest('A'), true);
  assert.equal(b.canRequest('A'), true);
  assert.equal(b.canRequest('B'), false);
  b.release('A');
  assert.equal(b.canRequest('B'), true);
  b.success(1);
  assert.equal(b.canRequest('C'), true);
  assert.equal(b.state, 'closed');
});
