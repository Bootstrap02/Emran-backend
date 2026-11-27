// Utils/clearPaymentData.js
// ONE-TIME utility to wipe all payment requests and financial logs.
// Call via: POST /mobilcreatepayment/clear-all-data
// DELETE THIS FILE (or remove the route) after use in production.

const asyncHandler   = require('express-async-handler');
const PaymentRequest = require('../Models/paymentRequestModel');
const FinancialLog   = require('../Models/financialLogModel');

const clearAllPaymentData = asyncHandler(async (req, res) => {
  const [requests, logs] = await Promise.all([
    PaymentRequest.deleteMany({}),
    FinancialLog.deleteMany({}),
  ]);

  console.log(`[CLEAR] Deleted ${requests.deletedCount} payment requests and ${logs.deletedCount} financial logs`);

  res.json({
    success: true,
    message: `Cleared ${requests.deletedCount} payment request(s) and ${logs.deletedCount} financial log(s)`,
    deleted: {
      paymentRequests: requests.deletedCount,
      financialLogs:   logs.deletedCount,
    },
  });
});

module.exports = { clearAllPaymentData };
