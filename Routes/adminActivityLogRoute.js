
const express = require('express');
const router = express.Router();
const { getLogs, getLogAdmins } = require('../Controllers/adminActivityLogCtrl');

// Public for now — consider adding verifyJwt/role check for admin access
router.get('/admins', getLogAdmins); // must stay above '/'
router.get('/', getLogs);

module.exports = router;
