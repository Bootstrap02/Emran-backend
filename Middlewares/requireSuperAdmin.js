const jwt = require('jsonwebtoken');
const Admin = require('../Models/fortuneAdminModel');

const SUPER_ADMIN_ID = '6a3a408087e7a7380d79d4db';

// Who is calling is read from the signed login token, never from the request body.
const requireSuperAdmin = async (req, res, next) => {
  const header = req.headers.authorization || '';
  let id;
  try {
    const decoded = jwt.verify(header.replace(/^Bearer /, ''), process.env.JWT_SECRET);
    if (decoded.role !== 'admin') throw new Error('not an admin token');
    id = String(decoded.id);
  } catch (e) {
    return res.status(401).json({ message: 'Please log in again as an admin.' });
  }
  try {
    const admin = await Admin.findById(id).select('role');
    if (!admin || (id !== SUPER_ADMIN_ID && admin.role !== 'superadmin')) {
      return res.status(403).json({ message: 'Only a super admin can manage admin accounts.' });
    }
    if (req.body) req.body.adminId = id;
    next();
  } catch (e) { next(e); }
};

module.exports = { requireSuperAdmin };
