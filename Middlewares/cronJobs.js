

// Middlewares/cronJobs.js
// This is the file imported by index.js — all cron jobs must be here

const cron = require('node-cron');
const mongoose = require('mongoose');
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

// ── 2. Milestone birthday reminder — 8 AM Africa/Lagos ───────────────────────
// Checks for milestone birthdays (70,80,90,100) occurring 4 days from today OR SOONER (0–4 days),
// so a missed run (e.g. the server was asleep) is caught up on the next one. Each member is alerted once
// per birthday (tracked on the member record), not on every day of the window.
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

// ── 3. Startup catch-up ──────────────────────────────────────────────────────
// node-cron does NOT run a job it missed while the server was asleep/restarting. So shortly after the server
// is up and connected to MongoDB, run the milestone check once. Already-alerted members are skipped, so this
// can never cause a repeat email — it only sends alerts that were missed.
const runStartupCatchUp = () => setTimeout(async () => {
  console.log('[Milestone Cron] Startup catch-up check...');
  try { await checkMilestoneUpcoming({}, null); }
  catch (err) { console.error('[Milestone Cron] Startup catch-up failed:', err.message || err); }
}, 60 * 1000).unref();
if (mongoose.connection.readyState === 1) runStartupCatchUp();
else mongoose.connection.once('open', runStartupCatchUp);

console.log('[Cron] All jobs scheduled — birthday check and milestone reminder at 8 AM Africa/Lagos');
