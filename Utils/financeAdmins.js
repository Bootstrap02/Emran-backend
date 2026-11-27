// Utils/financeAdmins.js
// Only these three admins may confirm (approve) or reject user payment requests:
//   • 6a3a408087e7a7380d79d4db — Super Admin (Louis Joseph)
//   • 6999df66f376727075f54035 — Fortunatus Udegbue (fxudegbu@gmail.com)
//   • 69d3b77382493542548a278a — Adebiyi Aderinto (biyimail@gmail.com, President)
// Same list the admin site uses to show the Account & Dues tabs (AUTHORIZED_ACCOUNT_DUES_ADMIN_IDS in Pages/User.js).
const jwt = require('jsonwebtoken');

const FINANCE_ADMIN_IDS = [
  '6a3a408087e7a7380d79d4db',
  '6999df66f376727075f54035',
  '69d3b77382493542548a278a',
];

// Express middleware. The admin is identified from the signed login token (Authorization: Bearer ...),
// NOT from a value the browser could simply claim in the request body.
const requireFinanceAdmin = (req, res, next) => {
  const header = req.headers.authorization || '';
  const token  = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) {
    return res.status(401).json({ message: 'Your admin session has expired. Please log out and log in again.' });
  }
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return res.status(401).json({ message: 'Your admin session has expired. Please log out and log in again.' });
  }
  if (!FINANCE_ADMIN_IDS.includes(String(decoded.id))) {
    return res.status(403).json({ message: 'Only the Super Admin, the Treasurer and the President can confirm or reject payments.' });
  }
  req.financeAdminId = String(decoded.id);
  // make sure the activity log credits the verified admin
  if (req.body && typeof req.body === 'object') req.body.adminId = req.financeAdminId;
  next();
};

module.exports = { FINANCE_ADMIN_IDS, requireFinanceAdmin };
