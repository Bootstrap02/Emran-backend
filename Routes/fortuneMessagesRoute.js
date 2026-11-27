
// routes/messageRoutes.js (for fortuneMessageCtrl)
const express = require('express');
const router = express.Router();
const {
  userCreateMessage,
  adminCreateMessage,
  getAdminMessages,
  getUserMessages,
  getInbox,
  deleteUserConversation,
  deleteAllMessages,
} = require('../Controllers/fortuneMessageCtrl');

// IMPORTANT: '/inbox' MUST come before '/:id'. Express matches routes in
// the order they're registered — '/:id' matches ANY single path segment,
// so a request to '/inbox' would otherwise be swallowed by getAdminMessages
// with id="inbox" and incorrectly throw "Not authorized - Super admin only".
router.get('/inbox', getInbox);

router.post('/usercreatemessage', userCreateMessage);
router.delete('/conversation/:id', deleteUserConversation); // delete one user's whole thread
router.delete('/', deleteAllMessages);
router.get('/user/:id', getUserMessages);
router.get('/:id', getAdminMessages);
router.post('/admincreatemessage', adminCreateMessage);

module.exports = router;
