const express = require('express');
const router = express.Router();
const { sendRandomBulkMail } = require('../Controllers/bulkMailCtrl');

router.post('/send', sendRandomBulkMail);

module.exports = router;
