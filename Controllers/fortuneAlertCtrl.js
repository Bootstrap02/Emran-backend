// controllers/alertController.js
const asyncHandler = require('express-async-handler');
const Alert = require('../Models/fortuneAlertModel');
const Admin = require('../Models/fortuneAdminModel');
const AdminActivityLog = require('../Models/adminActivityLogModel');

async function logAdminActivity({ adminId, adminName, title, details, targetUser, targetUserName }) {
  try {
    await AdminActivityLog.create({ admin: adminId, adminName, title, details, targetUser, targetUserName });
  } catch (err) {
    console.error('AdminActivityLog write failed:', err.message || err);
  }
}


// Create Alert (Admin only)
const createAlert = asyncHandler(async (req, res) => {
  const { title, content } = req.body;
  const { id } = req.params; // createdBy comes from params

  if (!title || !content ) {
    res.status(400);
    throw new Error('All fields are required');
  }
// Optional: check admin exists
  const admin = await Admin.findById(id);
  if (!admin) {
    res.status(404);
    throw new Error('Admin not found');
  }
  const alert = await Alert.create({
    title,
    content,
    createdBy: id, // directly from params
  });

  try {
    const adminName = admin?.fullname || admin?.name || admin?.email || '';
    await logAdminActivity({
      adminId: id,
      adminName,
      title: 'Create Alert',
      details: `Created alert ${alert._id} - ${alert.title}`,
      targetUser: alert._id.toString(),
      targetUserName: alert.title,
    });
  } catch (err) {
    console.error('Log write failed:', err);
  }

  res.status(201).json({ success: true, alert });
});



// Get Alerts (for User or Admin)
const getAlerts = asyncHandler(async (req, res) => {
  const alerts = await Alert.find()
  .populate('createdBy', 'fullname email') // optional: show who created it
    .sort({ createdAt: -1 })
    .limit(20);

  res.json({ success: true, alerts });
});


// Update Alert (Admin only)
const updateAlert = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { title, content } = req.body;

  const alert = await Alert.findById(id);
  if (!alert) {
    res.status(404);
    throw new Error('Alert not found');
  }

  alert.title = title || alert.title;
  alert.content = content || alert.content;

  const updatedAlert = await alert.save();

  try {
    const adminId = req.body.adminId || req.query.adminId || req.headers['x-admin-id'];
    let adminName = '';
    if (adminId) {
      const adminDoc = await Admin.findById(adminId).lean();
      adminName = adminDoc ? (adminDoc.fullname || adminDoc.name || adminDoc.email || '') : '';
    }

    await logAdminActivity({
      adminId,
      adminName,
      title: 'Update Alert',
      details: `Updated alert ${updatedAlert._id} - ${updatedAlert.title}`,
      targetUser: updatedAlert._id.toString(),
      targetUserName: updatedAlert.title,
    });
  } catch (err) {
    console.error('Log write failed:', err);
  }

  res.json({ success: true, updatedAlert });
});

// Delete Alert (Admin only)
const deleteAlert = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const alert = await Alert.findById(id);
  if (!alert) {
    res.status(404);
    throw new Error('Alert not found');
  }

  await Alert.findByIdAndDelete(id);

  try {
    const adminId = req.body.adminId || req.query.adminId || req.headers['x-admin-id'];
    let adminName = '';
    if (adminId) {
      const adminDoc = await Admin.findById(adminId).lean();
      adminName = adminDoc ? (adminDoc.fullname || adminDoc.name || adminDoc.email || '') : '';
    }

    await logAdminActivity({
      adminId,
      adminName,
      title: 'Delete Alert',
      details: `Deleted alert ${alert._id} - ${alert.title}`,
      targetUser: alert._id.toString(),
      targetUserName: alert.title,
    });
  } catch (err) {
    console.error('Log write failed:', err);
  }

  res.json({ success: true, message: 'Alert deleted successfully' });
});

module.exports = {
  createAlert,
  getAlerts,
  updateAlert,
  deleteAlert,
};