

// Middlewares/cronJobs.js
// This is the file imported by index.js — all cron jobs must be here

const cron = require('node-cron');
const { checkBirthdays }            = require('../Controllers/fortuneAdminCtrl');
const { checkMilestoneUpcoming }    = require('../Utils/milestoneBirthdayReminder');

// ── 1. Daily birthday check — 8 AM Africa/Lagos ──────────────────────────────
// Sends happy birthday emails + tomorrow digest to admin email
cron.schedule('0 8 * * *', async () => {
  console.log('Running daily birthday check...');
  try {
    const req = {};
    const res = {
      status(code) { console.log('Birthday check status:', code); return this; },
      json(payload) { console.log('Birthday check result:', JSON.stringify(payload)); },
    };
    await checkBirthdays(req, res);
  } catch (err) {
    console.error('Birthday check failed:', err.message || err);
  }
}, { scheduled: true, timezone: 'Africa/Lagos' });

// ── 2. 4-day milestone birthday reminder — 8 AM Africa/Lagos ─────────────────
// Checks for milestone birthdays (70,80,90,100) occurring 4 days from today
// Sends advance notice to Mrs. Beatrice Atekha + CC annuitants + fxudegbu
cron.schedule('0 8 * * *', async () => {
  console.log('[Milestone Cron] Running 4-day milestone birthday check...');
  try {
    await checkMilestoneUpcoming({}, null);
    console.log('[Milestone Cron] Completed successfully');
  } catch (err) {
    console.error('[Milestone Cron] Failed:', err.message || err);
  }
}, { scheduled: true, timezone: 'Africa/Lagos' });

console.log('[Cron] All jobs scheduled — birthday check and milestone reminder at 8 AM Africa/Lagos');
