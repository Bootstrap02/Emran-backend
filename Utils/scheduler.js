// Utils/scheduler.js
// All cron jobs — import once in index.js after DB connects:
//   require('./Utils/scheduler');

const cron = require('node-cron');
const { checkBirthdays }             = require('../Controllers/fortuneAdminCtrl');
const { scheduleMilestoneReminder }  = require('./milestoneBirthdayReminder');

// ── 1. Daily birthday check — midnight Africa/Lagos ──────────────────────────
// Sends happy birthday emails today + tomorrow digest to admin
cron.schedule('0 0 * * *', async () => {
  console.log('[Cron] Running daily birthday check at midnight...');
  try {
    const req = {};
    const res = {
      status(code) { return this; },
      json(data)   { console.log('[Cron] Birthday result:', JSON.stringify(data)); },
    };
    await checkBirthdays(req, res);
    console.log('[Cron] Birthday check completed');
  } catch (err) {
    console.error('[Cron] Birthday check FAILED:', err.message);
    console.error(err.stack);
  }
}, { scheduled: true, timezone: 'Africa/Lagos' });

// ── 2. 4-day milestone birthday reminder — 8 AM daily Africa/Lagos ───────────
// Separate from checkBirthdays — does NOT touch the existing function
scheduleMilestoneReminder();

console.log('[Scheduler] All cron jobs registered');
