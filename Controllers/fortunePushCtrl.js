// Controllers/fortunePushCtrl.js
// NOTE: This file MUST be named fortunePushCtrl.js to match the import
// in notificationRoutes.js which does:
//   require('../Controllers/fortunePushCtrl')

const webpush    = require('web-push');
const asyncHandler = require('express-async-handler');
const PushSubscription = require('../Models/fortunePushSubscriptionModel');

// Set VAPID details once at module load.
// These env vars MUST be set on your server (.env file).
// Generate keys once with:
//   node -e "const wp=require('web-push'); console.log(wp.generateVAPIDKeys());"
// Then add to .env:
//   VAPID_PUBLIC_KEY=<publicKey>
//   VAPID_PRIVATE_KEY=<privateKey>
//   VAPID_MAILTO=mailto:emranannuitants@gmail.com
webpush.setVapidDetails(
  process.env.VAPID_MAILTO || 'mailto:emranannuitants@gmail.com',
  process.env.VAPID_PUBLIC_KEY,
  process.env.VAPID_PRIVATE_KEY
);

/* ── Return the public VAPID key to the frontend ── */
const getVapidPublicKey = (req, res) => {
  const key = process.env.VAPID_PUBLIC_KEY;
  if (!key) {
    console.error('VAPID_PUBLIC_KEY not set in environment');
    return res.status(500).json({ message: 'Push notifications not configured on server' });
  }
  res.json({ publicKey: key });
};

/* ── Save / update a push subscription from a browser ──
   Called when a member clicks "Allow" on the Dashboard.
   The subscription object is the browser's PushSubscription JSON.
   We upsert by endpoint so re-subscriptions don't create duplicates. */
const saveSubscription = asyncHandler(async (req, res) => {
  const { subscription, userId } = req.body;
  if (!subscription || !subscription.endpoint) {
    return res.status(400).json({ message: 'Invalid subscription — endpoint missing' });
  }
  await PushSubscription.findOneAndUpdate(
    { endpoint: subscription.endpoint },
    { subscription, userId: userId || null, updatedAt: new Date() },
    { upsert: true, new: true }
  );
  res.json({ success: true, message: 'Subscription saved' });
});

/* ── Core broadcast function ──
   Call this from ANY controller that creates content members should know about.
   It loads all subscriptions from MongoDB and fires web-push to each one.
   Stale subscriptions (410 Gone) are automatically deleted. */
const notifyAll = async (title, body, url = '/dashboard', image = null) => {
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) {
    console.warn('[Push] VAPID keys not set — skipping push broadcast');
    return;
  }

  let subscriptions;
  try {
    subscriptions = await PushSubscription.find({});
  } catch (err) {
    console.error('[Push] DB read error:', err.message);
    return;
  }

  if (!subscriptions.length) {
    console.log('[Push] No subscribers yet');
    return;
  }

  const payload = JSON.stringify({
    title,
    body,
    icon:  '/emran-icon.png',
    badge: '/emran-icon.png',
    url,
    // image is the first image of the news event — shown inside the notification
    // on Android Chrome and desktop Chrome. Null = no image shown.
    image: image || null,
  });

  let sent = 0;
  let removed = 0;

  await Promise.allSettled(
    subscriptions.map(async (doc) => {
      try {
        await webpush.sendNotification(doc.subscription, payload);
        sent++;
      } catch (err) {
        if (err.statusCode === 410 || err.statusCode === 404) {
          // Subscription expired or was manually revoked by the user
          await PushSubscription.deleteOne({ _id: doc._id });
          removed++;
        } else {
          console.error('[Push] Send error for', doc.endpoint?.slice(0, 40), err.statusCode, err.message);
        }
      }
    })
  );

  console.log(`[Push] Sent: ${sent}/${subscriptions.length}, removed stale: ${removed}`);
};

/* ── HTTP endpoint — trigger a manual broadcast from the admin portal ── */
/* ── HTTP endpoint — trigger a manual broadcast from the admin portal ── */
const sendPushToAll = asyncHandler(async (req, res) => {
  const { title, body, url, image } = req.body;
  if (!title || !body) {
    return res.status(400).json({ message: 'title and body are required' });
  }
  // FIX: this previously called notifyAll(title, body, url) — dropping the
  // 4th argument entirely, even though notifyAll and the service worker
  // both already fully support an image. That's the one missing link.
  await notifyAll(title, body, url || '/dashboard', image || null);
  res.json({ success: true, message: 'Push broadcast complete' });
});


module.exports = { getVapidPublicKey, saveSubscription, sendPushToAll, notifyAll };

