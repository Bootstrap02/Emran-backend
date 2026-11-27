
// routes/notificationRoutes.js
const express = require('express');
const router = express.Router();

const {
  createNotification,
  getNotifications,
  getNotification,
  updateNotification,
  deleteNotification,
} = require('../Controllers/fortuneNotificationsCtrl');

const {
  getVapidPublicKey,
  saveSubscription,
  sendPushToAll,
} = require('../Controllers/fortunePushCtrl');

// ─────────────────────────────────────────────────────────────────────────────
// CRITICAL: Push routes MUST come before /:id routes.
// Express matches top-to-bottom. If /:id is registered first, Express will
// treat the literal string "push" as an id parameter and try to find a
// notification with id="push" — which returns 404 every time.
// The push routes will never be reached if placed after /:id.
// ─────────────────────────────────────────────────────────────────────────────

// Push notification routes — registered FIRST
router.get('/push/vapid-key', getVapidPublicKey);
router.post('/push/subscribe', saveSubscription);
router.post('/push/send-all', sendPushToAll);

// Notification CRUD routes — registered AFTER push routes
router.get('/', getNotifications);
router.post('/:id', createNotification);
router.get('/:id', getNotification);
router.put('/:id', updateNotification);
router.delete('/:id', deleteNotification);

module.exports = router;
