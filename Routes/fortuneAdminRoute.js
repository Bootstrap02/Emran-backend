
// routes/adminRoutes.js (for fortunAdminCtrl)
const express = require('express');
const router = express.Router();

const { checkMilestoneUpcoming } = require('../Utils/milestoneBirthdayReminder');
const { requireFinanceAdmin } = require('../Utils/financeAdmins');
const {
  createAdmin,
  loginAdmin,
  getAllAdmins,
  getAdmin,
  updateAdmin,
  deleteAdmin,
  approveSignup,
  disapproveSignup,
  updateUserProfile,
  deleteUserAccount,
  getAllUsers,
  dataQuery,
  findUsers,
  findUsersByDuesStatus,
  getUserById,
  approvePaymentCurrentYear,
  approvePaymentNextYear,
  disapprovePayment,
  resendPaymentEmail,
  resendWelcomeEmail,
  sendWelcomeEmail,
  deleteDuesYear,
  clearSuperAdminQueues,
  bulkMigrateSingleMember,
  bulkMigrateAll,
  checkBirthdays,
  listBirthdays, 
  getUsersDob, 
  getMilestoneMembers, 
  clearUnderageDob,
} = require('../Controllers/fortuneAdminCtrl');
const { importEmranMembers, debugImportEmranMembers, deleteAllUsers } = require('../Controllers/fortuneImportEmranMembers');

// Routes (controller-handlers)
router.post('/create', createAdmin);
router.post('/login', loginAdmin);
router.post('/resendpaymentemail', resendPaymentEmail);
router.post('/resendwelcomeemail', resendWelcomeEmail);
router.post('/sendwelcomeemail', sendWelcomeEmail);
router.get('/all', getAllAdmins);
router.get('/dob', getUsersDob);
router.get('/admin', getAdmin);
router.put('/update/:id', updateAdmin);
router.delete('/delete/:id', deleteAdmin);
router.put('/approve', approveSignup);
router.put('/disapprove', disapproveSignup);
router.put('/approvepayment', requireFinanceAdmin, approvePaymentCurrentYear);   // Super Admin / Treasurer / President only
router.put('/approvenextpayment', requireFinanceAdmin, approvePaymentNextYear); // Super Admin / Treasurer / President only
router.put('/clearsuperadmin', clearSuperAdminQueues);
router.delete('/deletedueyear', deleteDuesYear);
router.put('/disapprovepayment', requireFinanceAdmin, disapprovePayment);       // Super Admin / Treasurer / President only
router.put('/updateuser/', updateUserProfile);
router.delete('/deleteuser/', deleteUserAccount);
router.get('/getusers/', getAllUsers);
router.get('/dataquery', dataQuery);
router.post('/clear-underage-dob', clearUnderageDob); // one-time cleanup, super admin only (preview unless apply:true)
router.get('/findusername/', findUsers);
router.get('/finduserdues/', findUsersByDuesStatus);
router.get('/finduser/:id', getUserById);
router.post('/import-members', importEmranMembers); // or use protectAdmin
router.post('/debug-members', debugImportEmranMembers); // or use protectAdmin
// router.delete('/delete-members', deleteAllUsers); // or use protectAdmin
router.get('/listbirthdays', listBirthdays);
router.get('/milestone-members', getMilestoneMembers);
router.put('/migrate-member', bulkMigrateSingleMember);
router.put('/migrate-all', bulkMigrateAll);
router.get('/checkbirthdays', checkBirthdays);
// ADD THESE LINES to your fortuneAdminRoute.js
// Place them after the existing router.get('/checkbirthdays', checkBirthdays) line

// Import at top of file — add to existing imports:
// const { checkMilestoneUpcoming } = require('../Utils/milestoneBirthdayReminder');

// Route to add:
router.post('/check-birthdays',         checkBirthdays);          // manual trigger (POST version)
router.post('/check-milestone-upcoming', checkMilestoneUpcoming); // 4-day milestone reminder manual trigger



module.exports = router;
