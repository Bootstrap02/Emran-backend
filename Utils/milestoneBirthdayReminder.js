// Utils/milestoneBirthdayReminder.js
// SEPARATE from checkBirthdays — do NOT touch the existing function.
//
// Advance notice for upcoming MILESTONE birthdays (70, 80, 90, 100).
//
// "4 days AND BELOW": every run alerts for milestone birthdays that are 0–4 days away (not only exactly 4).
// So if the server was asleep on the 4-day mark, the next run (at 3 days, 2 days …) still sends the alert.
//
// To keep that from emailing the same member on day 4, 3, 2, 1 and 0, each alert is recorded on the member
// (user.milestoneAlertsSent, "birthdayYear|age") after the email is SUCCESSFULLY sent:
//   * Cron / startup catch-up  -> only members not yet alerted for that birthday.
//   * Manual button (admin)    -> re-sends everyone in the 0–4 day window, regardless of what was sent before.
//
// Email layout: stacked card per member (no wide table — mobile email clients can't scroll one sideways).

const cron       = require('node-cron');
const { Resend } = require('resend');
const User       = require('../Models/fortuneUsersModel');

const resend = new Resend(process.env.EMRAN_RESEND_API_KEY);

const BEATRICE_EMAIL   = process.env.BEATRICE_EMAIL   || 'boathekame@gmail.com';
const ANNUITANTS_EMAIL = 'emranannuitants@gmail.com';
const UNCLE_EMAIL      = 'fxudegbu@gmail.com';

const MILESTONE_AGES = [70, 80, 90, 100];   // 60 is NOT a milestone age
const WINDOW_DAYS    = 4;                   // alert when the birthday is this many days away OR FEWER
const LAGOS_TZ       = 'Africa/Lagos';
const DAY_MS         = 86400000;

const MILESTONE_BENEFITS = {
  70:  '&#8358;50,000',
  80:  '&#8358;60,000',
  90:  '&#8358;80,000',
  100: '&#8358;100,000',
};

const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Today's CALENDAR date in Lagos, as UTC-midnight milliseconds (so day arithmetic is exact).
const todayInLagos = (now = new Date()) => {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: LAGOS_TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(now).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

const dayLabel = (n) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);

// Pure function: which of these members have a milestone birthday 0..windowDays days from `todayUtc`?
// Date of birth is a date-only value stored at UTC midnight, so it is read in UTC (see Utils/dateOnly.js).
const findUpcoming = (members, todayUtc, windowDays = WINDOW_DAYS) => {
  const thisYear = new Date(todayUtc).getUTCFullYear();
  const out = [];
  for (const m of members) {
    const dob = new Date(m.dateOfBirth);
    if (isNaN(dob.getTime())) continue;
    // Check this year and next, so a window that crosses 31 Dec → 1 Jan still works.
    for (const year of [thisYear, thisYear + 1]) {
      const age = year - dob.getUTCFullYear();
      if (!MILESTONE_AGES.includes(age)) continue;
      const birthday = Date.UTC(year, dob.getUTCMonth(), dob.getUTCDate());
      const daysAway = Math.round((birthday - todayUtc) / DAY_MS);
      if (daysAway < 0 || daysAway > windowDays) continue;
      out.push({ member: m, age, year, daysAway, birthday, key: `${year}|${age}` });
    }
  }
  return out.sort((a, b) => a.daysAway - b.daysAway || String(a.member.fullname).localeCompare(String(b.member.fullname)));
};

const buildEmail = (upcoming) => {
  const labelStyle = 'padding:8px 16px;font-size:12px;color:#888;';
  const valueStyle = 'padding:8px 16px;font-size:13px;text-align:right;color:#1f2937;word-break:break-all;';
  const fmt = (ms) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

  const cards = upcoming.map(({ member: m, age, daysAway, birthday }) => `
        <div style="background:#fff;border-radius:8px;margin-bottom:14px;overflow:hidden;border:1px solid #e5e7eb;">
          <div style="background:#001F5B;padding:12px 16px;">
            <span style="color:#fff;font-weight:bold;font-size:14px;">${escapeHtml(m.fullname)}</span>
          </div>
          <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
            <tr>
              <td style="${labelStyle}">Turning</td>
              <td style="${valueStyle}font-weight:bold;color:#001F5B;">${age}</td>
            </tr>
            <tr style="background:#f9fafb;">
              <td style="${labelStyle}">Birthday</td>
              <td style="${valueStyle}">${escapeHtml(fmt(birthday))} (<strong>${dayLabel(daysAway)}</strong>)</td>
            </tr>
            <tr>
              <td style="${labelStyle}">Email</td>
              <td style="${valueStyle}">${escapeHtml(m.email)}</td>
            </tr>
            <tr style="background:#f9fafb;">
              <td style="${labelStyle}">Phone</td>
              <td style="${valueStyle}">${escapeHtml(m.phone || 'N/A')}</td>
            </tr>
            <tr>
              <td style="${labelStyle}">Benefit</td>
              <td style="${valueStyle}font-weight:bold;color:#E30613;">${MILESTONE_BENEFITS[age] || 'N/A'}</td>
            </tr>
          </table>
        </div>`).join('');

  const n = upcoming.length;
  const html = `
<div style="font-family:Arial,sans-serif;max-width:700px;margin:0 auto;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;">
  <div style="background:#001F5B;padding:24px 32px;">
    <h2 style="color:#fff;margin:0;font-size:20px;">EMRAN — Milestone Birthday Alert</h2>
  </div>
  <div style="padding:32px;background:#f9fafb;">
    <p style="font-size:15px;">Dear EMRAN EXCOS ,</p>
    <p style="font-size:14px;">
      The following <strong>${n}</strong> member${n > 1 ? 's' : ''} will celebrate a <strong>milestone birthday</strong>
      within the next <strong>${WINDOW_DAYS} days</strong>:
    </p>

    <div style="margin:16px 0;">${cards}</div>

    <p style="font-size:13px;color:#888;margin-top:16px;">
      This is an automated advance notice from the EMRAN Portal.<br/>
      Please initiate the milestone payment request process via the Admin Portal.
    </p>
  </div>
  <div style="background:#E30613;padding:12px 32px;text-align:center;">
    <p style="color:#fff;margin:0;font-size:12px;">EMRAN • emranannuitants@gmail.com • +234 906 941 2463</p>
  </div>
</div>`;

  const days = [...new Set(upcoming.map(u => u.daysAway))];
  const when = days.length === 1 ? dayLabel(days[0]) : `within ${WINDOW_DAYS} days`;
  const subject = `EMRAN: ${n} Milestone Birthday${n > 1 ? 's' : ''} ${when} — ${fmt(upcoming[0].birthday)}`;
  return { html, subject };
};

let running = false;   // stops the 8 AM cron and the startup catch-up from sending twice at the same moment

// ── Core function ─────────────────────────────────────────────────────────────
// Called by cron / startup with (req = {}, res = null)  -> only NEW alerts (not already sent)
// Called by the admin button with a real res            -> re-sends everyone in the 0–4 day window
const checkMilestoneUpcoming = async (req, res, opts = {}) => {
  const manual = Boolean(res && typeof res.json === 'function');
  const reply = (status, body) => { if (manual) { if (status !== 200) res.status(status); res.json(body); } };

  if (running) {
    console.log('[Milestone Reminder] Another check is already running — skipping');
    return reply(200, { success: true, message: 'A milestone check is already running. Please try again in a minute.', count: 0 });
  }
  running = true;

  try {
    const todayUtc = todayInLagos(opts.now || new Date());

    const members = await User.find({
      dateOfBirth: { $exists: true, $ne: null },
      role: 'member',
    }).select('fullname email phone dateOfBirth milestoneAlertsSent');

    const inWindow = findUpcoming(members, todayUtc);
    const upcoming = manual ? inWindow : inWindow.filter(u => !(u.member.milestoneAlertsSent || []).includes(u.key));

    if (upcoming.length === 0) {
      const msg = manual
        ? `No milestone birthdays in the next ${WINDOW_DAYS} days`
        : `No new milestone birthdays within ${WINDOW_DAYS} days (nothing to alert)`;
      console.log(`[Milestone Reminder] ${msg}`);
      return reply(200, { success: true, message: msg, count: 0 });
    }

    const { html, subject } = buildEmail(upcoming);
    const { error } = await resend.emails.send({
      from:    'EMRAN Portal <noreply@emran.center>',
      to:      [BEATRICE_EMAIL],
      cc:      [ANNUITANTS_EMAIL, UNCLE_EMAIL, 'nellievision@gmail.com'],
      subject,
      html,
    });
    // Resend reports failures in `error` instead of throwing. Treat that as a failure so nothing is marked as
    // sent — the next run (tomorrow, or the next restart) tries again while the birthday is still in the window.
    if (error) throw new Error(error.message || 'Email provider rejected the message');

    // Only now, after a successful send, remember what was alerted.
    for (const u of upcoming) {
      await User.updateOne({ _id: u.member._id }, { $addToSet: { milestoneAlertsSent: u.key } });
    }

    console.log(`[Milestone Reminder] Notice sent — ${upcoming.length} member(s): ${upcoming.map(u => `${u.member.fullname} (${dayLabel(u.daysAway)})`).join(', ')}`);
    return reply(200, {
      success: true,
      message: `Milestone reminder sent for ${upcoming.length} member(s)`,
      count:   upcoming.length,
      members: upcoming.map(u => u.member.fullname),
    });
  } catch (err) {
    console.error('[Milestone Reminder] Error:', err.message);
    return reply(500, { success: false, message: err.message });
  } finally {
    running = false;
  }
};

// ── Cron — runs daily at 8 AM Africa/Lagos ───────────────────────────────────
const scheduleMilestoneReminder = () => {
  cron.schedule('0 8 * * *', async () => {
    console.log('[Cron] Running milestone birthday check (0–4 days ahead)...');
    await checkMilestoneUpcoming({}, null);
  }, { scheduled: true, timezone: LAGOS_TZ });

  console.log('[Cron] Milestone reminder scheduled — 8 AM daily Africa/Lagos (alerts for birthdays 4 days away or fewer)');
};

module.exports = { checkMilestoneUpcoming, scheduleMilestoneReminder, _internals: { findUpcoming, todayInLagos, WINDOW_DAYS } };
