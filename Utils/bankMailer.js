// Utils/bankMailer.js
// Sends the payment instruction letter to UBA / Zenith FROM the registered EMRAN annuitants Gmail account,
// because the banks only honour instructions that come from the email address on their mandate.
// Everything else in the system keeps using Resend (noreply@emran.center).
//
// Delivery is through the official Gmail API over HTTPS (port 443), NOT SMTP — Render's free tier blocks SMTP ports.
// Auth is OAuth2 with a long-lived refresh token; access tokens are fetched automatically and cached.
//
// Env vars (set on Render only — never commit them):
//   ANNUITANTS_GMAIL_USER   emranannuitants@gmail.com
//   GMAIL_CLIENT_ID
//   GMAIL_CLIENT_SECRET
//   GMAIL_REFRESH_TOKEN
//
// sendBankInstruction() NEVER throws. It returns { ok, messageId? , error? } so a mail problem
// can never break or reverse a payment. No secret or token is ever logged.

const MailComposer = require('nodemailer/lib/mail-composer'); // only builds the MIME message; no SMTP involved

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL  = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const TIMEOUT_MS = 20000;

let cachedToken = null;   // { value, expiresAt }

const fetchWithTimeout = async (url, options) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

// Exchange the refresh token for a short-lived access token (cached until ~1 min before expiry)
const getAccessToken = async () => {
  if (cachedToken && Date.now() < cachedToken.expiresAt) return cachedToken.value;

  const res = await fetchWithTimeout(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id:     process.env.GMAIL_CLIENT_ID,
      client_secret: process.env.GMAIL_CLIENT_SECRET,
      refresh_token: process.env.GMAIL_REFRESH_TOKEN,
      grant_type:    'refresh_token',
    }).toString(),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    // data.error is a short code like "invalid_grant" / "invalid_client" — safe to log, contains no secrets
    throw new Error(`Google token request failed (${res.status}): ${data.error || 'unknown'}${data.error_description ? ' - ' + data.error_description : ''}`);
  }

  cachedToken = {
    value: data.access_token,
    expiresAt: Date.now() + Math.max((Number(data.expires_in) || 3600) - 60, 60) * 1000,
  };
  return cachedToken.value;
};

// Build the full MIME message (HTML body + real PDF bytes) as a Buffer
const buildMime = ({ from, to, cc, subject, html, attachments }) =>
  new Promise((resolve, reject) => {
    new MailComposer({ from, to, cc, subject, html, attachments }).compile().build((err, message) =>
      err ? reject(err) : resolve(message)
    );
  });

const toBase64Url = (buf) =>
  buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// { to: [..], cc: [..], subject, html, attachments: [{ filename, content: Buffer, contentType }] }
const sendBankInstruction = async ({ to, cc, subject, html, attachments }) => {
  const user = process.env.ANNUITANTS_GMAIL_USER;
  if (!user || !process.env.GMAIL_CLIENT_ID || !process.env.GMAIL_CLIENT_SECRET || !process.env.GMAIL_REFRESH_TOKEN) {
    const msg = 'Gmail API env vars missing (ANNUITANTS_GMAIL_USER / GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET / GMAIL_REFRESH_TOKEN)';
    console.error('[BANK MAIL] Not sent:', msg);
    return { ok: false, error: msg };
  }
  if (typeof fetch !== 'function') {
    const msg = 'global fetch unavailable — Node 18+ is required';
    console.error('[BANK MAIL] Not sent:', msg);
    return { ok: false, error: msg };
  }

  try {
    const mime = await buildMime({
      from: `EMRAN Annuitants <${user}>`,   // must match the address registered with the bank
      to, cc, subject, html, attachments,
    });

    const send = async (token) =>
      fetchWithTimeout(SEND_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw: toBase64Url(mime) }),
      });

    let res = await send(await getAccessToken());
    if (res.status === 401) {            // cached token went stale — refresh once and retry
      cachedToken = null;
      res = await send(await getAccessToken());
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const reason = (data.error && (data.error.message || data.error.status)) || `HTTP ${res.status}`;
      throw new Error(`Gmail API send failed (${res.status}): ${reason}`);
    }

    console.log('[BANK MAIL] Sent via Gmail API. id:', data.id, '| to:', [].concat(to).join(', '));
    return { ok: true, messageId: data.id };
  } catch (err) {
    const reason = err.name === 'AbortError' ? 'request timed out' : err.message;
    console.error('[BANK MAIL] FAILED to send payment instruction:', reason);
    return { ok: false, error: reason };
  }
};

module.exports = { sendBankInstruction, _toBase64Url: toBase64Url, _buildMime: buildMime };
