
// Routes/fortuneAuthRoute.js
const express = require('express');
const router = express.Router();
const {
  createUser,
  loginUser,
  googleAuth,
  updateProfile,
  changePassword,
  forgotPassword,
  resetPassword,
  deleteAccount,
  uploadImages,
  getUser,
  getUsers,
  getOfficials,
  paymentConfirmation,
  sendMoveNotification,
  sendMoveNotifications,
  getAllProspects,
  syncAllProspectsToPending,
  syncUsersWithPaymentTokenToApprovals,
  addPositionField,
  getUnmodifiedUsers, 
  sendSupportMessageToEmail, // ← NEW: powers ReplyEmailModal everywhere
  getDateOfBirthCount, 
  bulkCreateDeceased
} = require('../Controllers/fortuneUsersCtrl');
const products = require('../Middlewares/uploadImages.js');

router.get('/getofficials', getOfficials);
router.get('/getusers', getUsers);
router.get('/getprospects', getAllProspects);
router.get('/getuser/:id', getUser);
router.get('/getdormantusers', getUnmodifiedUsers);
router.post('/register', createUser);
router.post('/pushusers', syncAllProspectsToPending);
router.post('/pushtoken', syncUsersWithPaymentTokenToApprovals);
router.post('/login', loginUser);
router.post('/google', googleAuth);
router.put('/confirmpayment/:id', paymentConfirmation);
router.put('/profile/:id', updateProfile);
router.put('/change-password/:id', changePassword);
router.put('/position', addPositionField);
router.post('/forgot-password', forgotPassword);
router.post('/reset-password/:token', resetPassword);
router.delete('/deleteuser/:id', deleteAccount);
router.put("/upload-fortune-image/:id", products.uploadPhotos.array('images', 10), products.productResizePhotos, uploadImages);
router.post('/email', sendMoveNotification);
router.post('/emails', sendMoveNotifications);
router.post('/support-email', sendSupportMessageToEmail); // ← NEW
router.get('/dob-count', getDateOfBirthCount);
router.post('/bulk-deceased', bulkCreateDeceased); // super-admin only (checked in the controller)


module.exports = router;
