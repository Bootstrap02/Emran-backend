

// Utils/milestoneBirthdayReminder.js
// SEPARATE from checkBirthdays — do NOT touch the existing function.
// This sends a 4-day advance notice for upcoming milestone birthdays.
// Runs daily at 8 AM Africa/Lagos via cron.
// Also exportable as checkMilestoneUpcoming for manual button trigger.
//
// FIX (v2): overflow-x:auto on a wide table is unreliable in mobile email
// clients (Gmail app / Apple Mail intercept the swipe as "next email"
// instead of scrolling the div). Replaced the wide table with a stacked
// card per member — Name as the card header, then Age / Email / Phone /
// Benefit each on their own row. Nothing to scroll sideways, so every
// field is always visible regardless of screen width or email client.

const cron       = require('node-cron');
const { Resend } = require('resend');
const User       = require('../Models/fortuneUsersModel');

const resend = new Resend(process.env.EMRAN_RESEND_API_KEY);

const BEATRICE_EMAIL  = process.env.BEATRICE_EMAIL   || 'boathekame@gmail.com';
const ANNUITANTS_EMAIL = 'emranannuitants@gmail.com';
const UNCLE_EMAIL     = 'fxudegbu@gmail.com';

const MILESTONE_AGES = [70, 80, 90, 100];   // 60 is NOT a milestone age

const MILESTONE_BENEFITS = {
  70:  '&#8358;50,000',
  80:  '&#8358;60,000',
  90:  '&#8358;80,000',
  100: '&#8358;100,000',
};

// ── Core function ─────────────────────────────────────────────────────────────
const checkMilestoneUpcoming = async (req, res) => {
  try {
    const today  = new Date();
    const target = new Date(today);
    target.setDate(today.getDate() + 4); // 4 days from now

    const targetDay   = target.getDate();
    const targetMonth = target.getMonth() + 1;
    const targetYear  = target.getFullYear();

    const members = await User.find({
      dateOfBirth: { $exists: true, $ne: null },
      role: 'member',
    }).select('fullname email phone dateOfBirth');

    const upcoming = members.filter(m => {
      const dob = new Date(m.dateOfBirth);
      const age = targetYear - dob.getFullYear();
      if (!MILESTONE_AGES.includes(age)) return false;
      return dob.getDate() === targetDay && (dob.getMonth() + 1) === targetMonth;
    });

    if (upcoming.length === 0) {
      console.log('[Milestone Reminder] No milestone birthdays in 4 days');
      if (res && typeof res.json === 'function') {
        return res.json({ success: true, message: 'No milestone birthdays in 4 days', count: 0 });
      }
      return;
    }

    const dateStr = target.toLocaleDateString('en-GB', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    });

    // One "card" per member — a small header row (name) followed by a
    // label/value row for each field. Two columns only (label + value),
    // so it always fits the screen width — no horizontal scrolling needed.
    const labelStyle = 'padding:8px 16px;font-size:12px;color:#888;';
    const valueStyle = 'padding:8px 16px;font-size:13px;text-align:right;color:#1f2937;word-break:break-all;';

    const cards = upcoming.map(m => {
      const age     = targetYear - new Date(m.dateOfBirth).getFullYear();
      const benefit = MILESTONE_BENEFITS[age] || 'N/A';
      return `
        <div style="background:#fff;border-radius:8px;margin-bottom:14px;overflow:hidden;border:1px solid #e5e7eb;">
          <div style="background:#001F5B;padding:12px 16px;">
            <span style="color:#fff;font-weight:bold;font-size:14px;">${m.fullname}</span>
          </div>
          <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
            <tr>
              <td style="${labelStyle}">Turning</td>
              <td style="${valueStyle}font-weight:bold;color:#001F5B;">${age}</td>
            </tr>
            <tr style="background:#f9fafb;">
              <td style="${labelStyle}">Email</td>
              <td style="${valueStyle}">${m.email}</td>
            </tr>
            <tr>
              <td style="${labelStyle}">Phone</td>
              <td style="${valueStyle}">${m.phone || 'N/A'}</td>
            </tr>
            <tr style="background:#f9fafb;">
              <td style="${labelStyle}">Benefit</td>
              <td style="${valueStyle}font-weight:bold;color:#E30613;">${benefit}</td>
            </tr>
          </table>
        </div>`;
    }).join('');

    const html = `
<div style="font-family:Arial,sans-serif;max-width:700px;margin:0 auto;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;">
  <div style="background:#001F5B;padding:24px 32px;">
    <h2 style="color:#fff;margin:0;font-size:20px;">EMRAN — 4-Day Milestone Birthday Alert</h2>
  </div>
  <div style="padding:32px;background:#f9fafb;">
    <p style="font-size:15px;">Dear EMRAN EXCOS ,</p>
    <p style="font-size:14px;">
      The following <strong>${upcoming.length}</strong> member${upcoming.length > 1 ? 's' : ''} will
      celebrate a <strong>milestone birthday</strong> in <strong>4 days</strong> on
      <strong>${dateStr}</strong>:
    </p>

    <div style="margin:16px 0;">${cards}</div>

    <p style="font-size:13px;color:#888;margin-top:16px;">
      This is an automated 4-day advance notice from the EMRAN Portal.<br/>
      Please initiate the milestone payment request process via the Admin Portal.
    </p>
  </div>
  <div style="background:#E30613;padding:12px 32px;text-align:center;">
    <p style="color:#fff;margin:0;font-size:12px;">EMRAN • emranannuitants@gmail.com • +234 906 941 2463</p>
  </div>
</div>`;

    await resend.emails.send({
      from:    'EMRAN Portal <noreply@emran.center>',
      to:      [BEATRICE_EMAIL],
      cc:      [ANNUITANTS_EMAIL, UNCLE_EMAIL, 'nellievision@gmail.com' ],
      subject: `EMRAN: ${upcoming.length} Milestone Birthday${upcoming.length > 1 ? 's' : ''} in 4 Days — ${dateStr}`,
      html,
    });

    console.log(`[Milestone Reminder] 4-day notice sent — ${upcoming.length} member(s)`);

    if (res && typeof res.json === 'function') {
      res.json({
        success: true,
        message: `4-day milestone reminder sent for ${upcoming.length} member(s)`,
        count:   upcoming.length,
        members: upcoming.map(m => m.fullname),
      });
    }
  } catch (err) {
    console.error('[Milestone Reminder] Error:', err.message);
    if (res && typeof res.json === 'function') {
      res.status(500).json({ success: false, message: err.message });
    }
  }
};

// ── Cron — runs daily at 8 AM Africa/Lagos ───────────────────────────────────
const scheduleMilestoneReminder = () => {
  cron.schedule('0 8 * * *', async () => {
    console.log('[Cron] Running 4-day milestone birthday check...');
    await checkMilestoneUpcoming({}, null);
  }, { scheduled: true, timezone: 'Africa/Lagos' });

  console.log('[Cron] 4-day milestone reminder scheduled — 8 AM daily Africa/Lagos');
};

module.exports = { checkMilestoneUpcoming, scheduleMilestoneReminder };

