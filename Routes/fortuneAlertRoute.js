// routes/alertRoutes.js (for fortuneAlertCtrl)
const express = require('express');
const router = express.Router();
const {
  createAlert,
  getAlerts,
  updateAlert,
  deleteAlert,
} = require('../Controllers/fortuneAlertCtrl');

// Middleware
// const { protect, protectAdmin } = require('../middleware/authMiddleware');

router.post('/:id',  createAlert);
router.get('/',  getAlerts); // Users/Admins can get their own
router.put('/:id',  updateAlert);
router.delete('/:id',  deleteAlert);

module.exports = router;