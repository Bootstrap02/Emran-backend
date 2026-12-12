// Offline test of Utils/bankMailer.js with Google's endpoints mocked. No network, no real email.
// Run: node test/bankMailer.mock.test.js
const assert = require('assert');
process.env.ANNUITANTS_GMAIL_USER = 'emranannuitants@gmail.com';
process.env.GMAIL_CLIENT_ID = 'test-client-id';
process.env.GMAIL_CLIENT_SECRET = 'SUPERSECRET_CLIENT';
process.env.GMAIL_REFRESH_TOKEN = 'SUPERSECRET_REFRESH';


// If nodemailer isn't installed (e.g. sandbox without node_modules), use a minimal stand-in MIME builder so the
// rest of the logic can still be tested. With `npm install` done, the REAL nodemailer composer is used.
let usingRealComposer = true;
try { require.resolve('nodemailer/lib/mail-composer'); } catch (e) {
  usingRealComposer = false;
  const Module = require('module'); const origResolve = Module._resolveFilename;
  Module._resolveFilename = function (req, ...a) { return req === 'nodemailer/lib/mail-composer' ? req : origResolve.call(this, req, ...a); };
  require.cache['nodemailer/lib/mail-composer'] = { id: 'nodemailer/lib/mail-composer', filename: 'x', loaded: true, exports: class {
    constructor(o) { this.o = o; }
    compile() { const o = this.o; return { build: (cb) => {
      const att = o.attachments[0];
      cb(null, Buffer.from([
        `From: ${o.from}`, `To: ${[].concat(o.to).join(', ')}`, `Cc: ${[].concat(o.cc).join(', ')}`, `Subject: ${o.subject}`,
        'Content-Type: multipart/mixed; boundary="B"', '', '--B', 'Content-Type: text/html', '', o.html, '--B',
        `Content-Type: ${att.contentType}; name="${att.filename}"`, 'Content-Transfer-Encoding: base64',
        `Content-Disposition: attachment; filename="${att.filename}"`, '', att.content.toString('base64'), '--B--'].join('\r\n')));
    } }; }
  } };
}

const logs = [];
['log', 'error'].forEach(k => { const o = console[k]; console[k] = (...a) => { logs.push(a.join(' ')); o(...a); }; });

let calls = [], mode = 'ok';
global.fetch = async (url, opts) => {
  calls.push({ url, opts });
  if (url.includes('oauth2.googleapis.com')) {
    if (mode === 'badgrant') return { ok: false, status: 400, json: async () => ({ error: 'invalid_grant' }) };
    return { ok: true, status: 200, json: async () => ({ access_token: 'ACCESS_TOKEN_XYZ', expires_in: 3600 }) };
  }
  if (mode === 'sendfail') return { ok: false, status: 403, json: async () => ({ error: { message: 'Insufficient Permission' } }) };
  return { ok: true, status: 200, json: async () => ({ id: 'msg123' }) };
};

const { sendBankInstruction } = require('../Utils/bankMailer');
const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from([0, 1, 2, 250, 251, 252, 255]), Buffer.from('\n%%EOF')]);
const payload = {
  to: ['uba@example.com'], cc: ['cc1@example.com', 'treasurer@example.com'],
  subject: 'Payment Instruction - REQ-1 - N500,000',
  html: '<p>Dear Sir/Ma,</p><p>Amount: N500,000 - test</p>',
  attachments: [{ filename: 'Payment_Instruction_REQ-1.pdf', content: pdf, contentType: 'application/pdf' }],
};

(async () => {
  // 1. success path
  let r = await sendBankInstruction(payload);
  assert.strictEqual(r.ok, true); assert.strictEqual(r.messageId, 'msg123');
  const send = calls.find(c => c.url.includes('gmail.googleapis.com'));
  assert.strictEqual(send.opts.headers.Authorization, 'Bearer ACCESS_TOKEN_XYZ');
  const raw = JSON.parse(send.opts.body).raw;
  assert(!/[+/=]/.test(raw), 'raw must be base64url');
  const mime = Buffer.from(raw, 'base64');           // node accepts base64url
  const text = mime.toString('latin1');
  assert(/From: .*emranannuitants@gmail\.com/.test(text), 'From must be emranannuitants');
  assert(/To: uba@example\.com/.test(text));
  assert(/Cc: cc1@example\.com, treasurer@example\.com/.test(text));
  assert(text.includes('Payment Instruction'), 'subject present');
  assert(text.includes('Content-Type: application/pdf'));
  assert(text.includes('Payment_Instruction_REQ-1.pdf'));
  const b64 = text.split(/Content-Disposition: attachment[^\n]*\n\n?/)[1].split(/\r?\n--/)[0].replace(/\s+/g, '');
  assert(Buffer.from(b64, 'base64').equals(pdf), 'PDF bytes must round-trip exactly');
  console.log('✔ success path: From/To/Cc/subject/HTML ok, PDF bytes identical');

  // 2. token cached on second send
  calls = []; await sendBankInstruction(payload);
  assert.strictEqual(calls.filter(c => c.url.includes('oauth2')).length, 0);
  console.log('✔ access token cached');

  // 3. failures never throw
  mode = 'sendfail'; r = await sendBankInstruction(payload);
  assert.strictEqual(r.ok, false); console.log('✔ Gmail send failure returns ok:false, no throw');
  mode = 'badgrant'; delete require.cache[require.resolve('../Utils/bankMailer')];
  const fresh = require('../Utils/bankMailer');
  r = await fresh.sendBankInstruction(payload);
  assert.strictEqual(r.ok, false); assert(/invalid_grant/.test(r.error)); console.log('✔ bad refresh token returns ok:false, no throw');
  const saved = process.env.GMAIL_REFRESH_TOKEN; delete process.env.GMAIL_REFRESH_TOKEN;
  r = await fresh.sendBankInstruction(payload); assert.strictEqual(r.ok, false); process.env.GMAIL_REFRESH_TOKEN = saved;
  console.log('✔ missing env vars returns ok:false, no throw');

  // 4. no secrets in logs
  const all = logs.join('\n');
  assert(!all.includes('SUPERSECRET') && !all.includes('ACCESS_TOKEN_XYZ'), 'secrets leaked to logs');
  console.log('✔ no secrets or tokens in logs');
  console.log(usingRealComposer ? 'ALL PASSED (real nodemailer MIME builder)' : 'ALL PASSED (stand-in MIME builder; rerun after npm install to cover the real one)');
})().catch(e => { console.error('TEST FAILED:', e.message); process.exit(1); });
