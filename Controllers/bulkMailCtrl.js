
const asyncHandler = require('express-async-handler');
const { Resend } = require('resend');
const recipients = require('../Data/loremRecipients');
const messages = require('../Data/loremMessages');

const resend = new Resend(process.env.RESEND_API_KEY);

// Sender MUST be on your verified Resend domain (never gmail.com)
const FROM = 'EMRAN Technical Support Louis Joseph <noreply@campusify.net>';
const REPLY_TO = 'louisjoseph131@gmail.com'; // replies land here
const PHONE_DISPLAY = '+234 704 238 0116';
const PHONE_LINK = '+2347042380116';
const SITE = 'louisjoseph.vercel.app';
const BATCH_SIZE = 20;

// Addresses that asked to stop. Replace with a DB collection later.
const optedOut = new Set([]);

/* ---------- helpers ---------- */
const pickRandom = (arr) => arr[Math.floor(Math.random() * arr.length)];

const pickRandomRecipients = (list, n) => {
  const pool = [...list];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
};

const escapeHtml = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const isValidEmail = (e) => /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(e);

/**
 * Cleans a message body no matter how it was pasted:
 *  - removes [span_44](start_span) style copy/paste junk
 *  - removes a leading "Hello [Name]," (the template adds its own greeting)
 *  - removes the pasted signature + opt-out line (the template adds its own)
 *  - splits into readable paragraphs
 */
const toParagraphs = (raw) => {
  let t = String(raw || '')
    .replace(/\[span_\d+\]\((?:start|end)_span\)/g, '')
    .replace(/\[Name\]/gi, '')
    .trim();

  t = t.replace(/^\s*(?:hello|hi|dear)\s*,?\s*/i, '');
  t = t.replace(/If you'd prefer not to receive[\s\S]*$/i, '');
  t = t.replace(/(?:^|\s)(?:Warm regards|Best regards|Kind regards|Regards|Best),?\s+Louis Joseph[\s\S]*$/i, '');
  t = t.trim();

  if (/\n\s*\n/.test(t)) return t.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);

  // one big blob: group sentences two at a time
  const sentences = t.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z])/);
  const paras = [];
  for (let i = 0; i < sentences.length; i += 2) paras.push(sentences.slice(i, i + 2).join(' '));
  return paras.filter(Boolean);
};

/* ---------- email design ---------- */
const buildEmail = ({ subject, icon = '✉️', body }) => {
  const paragraphs = toParagraphs(body);
  const greeting = 'Hello,';
  const mailto = `mailto:${REPLY_TO}?subject=${encodeURIComponent('Re: ' + subject)}`;

  const paraHtml = paragraphs
    .map((p) => `<p style="margin:0 0 16px 0;font-size:16px;line-height:1.7;color:#374151;">${escapeHtml(p)}</p>`)
    .join('');

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f3f4fb;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(paragraphs[0] || subject).slice(0, 110)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4fb;padding:28px 12px;">
<tr><td align="center">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 6px 24px rgba(79,70,229,0.12);font-family:'Segoe UI',Helvetica,Arial,sans-serif;">

    <!-- header -->
    <tr><td align="center" bgcolor="#4f46e5" style="background:#4f46e5;background-image:linear-gradient(135deg,#4f46e5 0%,#7c3aed 100%);padding:36px 28px 30px 28px;">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td align="center" valign="middle" width="68" height="68" style="width:68px;height:68px;background:#ffffff;border-radius:34px;font-size:32px;line-height:68px;">${icon}</td>
      </tr></table>
      <h1 style="margin:18px 0 0 0;font-size:24px;line-height:1.3;color:#ffffff;font-weight:700;">${escapeHtml(subject)}</h1>
    </td></tr>

    <!-- body -->
    <tr><td style="padding:34px 34px 8px 34px;">
      <p style="margin:0 0 18px 0;font-size:18px;font-weight:600;color:#111827;">${greeting}</p>
      ${paraHtml}
    </td></tr>

    <!-- button -->
    <tr><td align="center" style="padding:8px 34px 30px 34px;">
      <a href="${mailto}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:600;font-size:16px;padding:14px 32px;border-radius:999px;">💬&nbsp; Reply to Louis</a>
    </td></tr>

    <!-- signature -->
    <tr><td style="padding:0 34px 30px 34px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e5e7eb;">
        <tr><td style="padding-top:22px;">
          <p style="margin:0;font-size:17px;font-weight:700;color:#111827;">Louis Joseph</p>
          <p style="margin:2px 0 14px 0;font-size:14px;color:#6b7280;">Full-Stack Developer &amp; Technical Support</p>
          <p style="margin:0 0 6px 0;font-size:14px;color:#374151;">✉️&nbsp; <a href="mailto:${REPLY_TO}" style="color:#4f46e5;text-decoration:none;">${REPLY_TO}</a></p>
          <p style="margin:0 0 6px 0;font-size:14px;color:#374151;">📞&nbsp; <a href="tel:${PHONE_LINK}" style="color:#4f46e5;text-decoration:none;">${PHONE_DISPLAY}</a></p>
          <p style="margin:0;font-size:14px;color:#374151;">🌐&nbsp; <a href="https://${SITE}" style="color:#4f46e5;text-decoration:none;">${SITE}</a></p>
        </td></tr>
      </table>
    </td></tr>

    <!-- footer -->
    <tr><td align="center" bgcolor="#f9fafb" style="background:#f9fafb;padding:18px 28px;">
      <p style="margin:0;font-size:12px;line-height:1.6;color:#9ca3af;">If you'd prefer not to receive messages like this, just reply and let me know.</p>
    </td></tr>

  </table>
</td></tr></table>
</body></html>`;

  const text =
    `Hello,\n\n` +
    paragraphs.join('\n\n') +
    `\n\nLouis Joseph\nFull-Stack Developer & Technical Support\n${REPLY_TO} | ${PHONE_DISPLAY} | ${SITE}\n\n` +
    `If you'd prefer not to receive messages like this, just reply and let me know.`;

  return { html, text };
};

/* ---------- controller ---------- */
// POST /bulkmail/send   body (optional): { "dryRun": false }  (defaults to dry run)
const sendRandomBulkMail = asyncHandler(async (req, res) => {
  const dryRun = req.body?.dryRun !== false;

  const eligible = recipients
    .map((e) => String(e).trim())
    .filter((e) => isValidEmail(e) && !optedOut.has(e.toLowerCase()));
  const chosen = pickRandomRecipients(eligible, BATCH_SIZE);

  const results = [];
  for (const to of chosen) {
    const msg = pickRandom(messages);
    const entry = { to, subject: msg.subject };

    if (dryRun) {
      results.push({ ...entry, status: 'dry-run' });
      continue;
    }

    try {
      const { html, text } = buildEmail(msg);
      // Resend does NOT throw on rejected sends; it returns { data, error }.
      const { data, error } = await resend.emails.send({
        from: FROM,
        reply_to: REPLY_TO,
        to,
        subject: msg.subject,
        html,
        text,
      });
      if (error) {
        results.push({ ...entry, status: 'failed', error: error.message || JSON.stringify(error) });
      } else {
        results.push({ ...entry, status: 'sent', resendId: data?.id });
      }
    } catch (err) {
      results.push({ ...entry, status: 'failed', error: err.message });
    }
    await new Promise((r) => setTimeout(r, 600)); // stay under Resend rate limit
  }

  res.json({
    dryRun,
    attempted: results.length,
    sent: results.filter((r) => r.status === 'sent').length,
    failed: results.filter((r) => r.status === 'failed').length,
    results,
  });
});

module.exports = { sendRandomBulkMail, buildEmail, toParagraphs };
