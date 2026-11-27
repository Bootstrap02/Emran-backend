

// routes/paymentRoutes.js
// Mount in app.js: app.use('/mobilcreatepayment', require('./routes/paymentRoutes'));

const express = require('express');
const router  = express.Router();
const {
  requestPresidentOtp,
  requestSecretaryOtp,
  submitRequest, presidentAction, secretaryAction,
  treasurerAction, resendOtp,
  getAllRequests, getRequest, getFinancialLog, getExcoPreview,
} = require('../Controllers/paymentCtrl');

// Specific literal routes BEFORE /:id wildcard
router.get('/all',           getAllRequests);
router.get('/financial-log', getFinancialLog);
router.get('/exco-preview',  getExcoPreview);   // read-only: who is President/Secretary/Treasurer + who gets EXCO notices

// Submit
router.post('/request/:adminId', submitRequest);

// OTP requests
router.post('/:id/request-president-otp',  requestPresidentOtp);
router.post('/:id/request-secretary-otp',  requestSecretaryOtp);

// Approval chain
router.put('/:id/president-action',  presidentAction);
router.put('/:id/secretary-action',  secretaryAction);
router.put('/:id/treasurer-action',  treasurerAction);
router.post('/:id/resend-otp',       resendOtp);

const { clearAllPaymentData } = require('../Utils/clearPaymentData');
router.delete('/clear-all-data', clearAllPaymentData);

// Single request
router.get('/:id', getRequest);

module.exports = router;
