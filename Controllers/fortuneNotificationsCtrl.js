// controllers/notificationController.js
const asyncHandler = require('express-async-handler');
const Notification = require('../Models/fortuneNotificationsModel');
const Admin = require('../Models/fortuneAdminModel');
const AdminActivityLog = require('../Models/adminActivityLogModel');
const { notifyAll } = require('./fortunePushCtrl');

async function logAdminActivity({ adminId, adminName, title, details, targetUser, targetUserName }) {
  try {
    await AdminActivityLog.create({ admin: adminId, adminName, title, details, targetUser, targetUserName });
  } catch (err) {
    console.error('AdminActivityLog write failed:', err.message || err);
  }
}

// Create notification (admin only)
const createNotification = asyncHandler(async (req, res) => {
  const { title, content } = req.body;
  const { id } = req.params; // createdBy comes from params

  if (!title || !content) {
    res.status(400);
    throw new Error('Title and content are required');
  }

  // Optional: check admin exists
  const admin = await Admin.findById(id);
  if (!admin) {
    res.status(404);
    throw new Error('Admin not found');
  }

  const notification = await Notification.create({
    title,
    content,
    createdBy: id, // directly from params
  });

  try {
    const adminName = admin?.fullname || admin?.name || admin?.email || '';
    await logAdminActivity({
      adminId: id,
      adminName,
      title: 'Create Notification',
      details: `Created notification ${notification._id} - ${notification.title}`,
      targetUser: notification._id.toString(),
      targetUserName: notification.title,
    });
    await notifyAll(title, content, '/newsevents');
  } catch (err) {
    console.error('Log write failed:', err);
  }

  res.status(201).json({
    success: true,
    message: 'Notification created successfully',
    notification,
  });
});

// Get all notifications (public or for everyone)
const getNotifications = asyncHandler(async (req, res) => {
  const notifications = await Notification.find()
    .populate('createdBy', 'fullname email') // optional: show who created it
    .sort({ createdAt: -1 })
    .limit(20);

  res.json({
    success: true,
    count: notifications.length,
    notifications,
  });
});

const getNotification = asyncHandler(async (req, res) => {
  const notification = await Notification.findById(req.params.id)
    .populate('createdBy',);

  if (!notification) {
    res.status(404);
    throw new Error('Notification not found');
  }

  res.json({ success: true, notification });
});


const updateNotification = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { title, content } = req.body;

  // Find notification
  const notification = await Notification.findById(id);
  if (!notification) {
    res.status(404);
    throw new Error('Notification not found');
  }

  // Update only allowed fields (createdBy is never touched)
  if (title) notification.title = title;
  if (content) notification.content = content;

  const updated = await notification.save();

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
      title: 'Update Notification',
      details: `Updated notification ${updated._id} - ${updated.title}`,
      targetUser: updated._id.toString(),
      targetUserName: updated.title,
    });
    await notifyAll(
      updated.title,
      updated.content,
      '/dashboard'
    );
  } catch (err) {
    console.error('Log write failed:', err);
  }

  res.json({
    success: true,
    message: 'Notification updated successfully',
    notification: updated,
  });
});

const deleteNotification = asyncHandler(async (req, res) => {
  const { id } = req.params;

  // Find and delete
  const notification = await Notification.findById(id);
  if (!notification) {
    res.status(404);
    throw new Error('Notification not found');
  }

  await Notification.findByIdAndDelete(id);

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
      title: 'Delete Notification',
      details: `Deleted notification ${notification._id} - ${notification.title}`,
      targetUser: notification._id.toString(),
      targetUserName: notification.title,
    });
  } catch (err) {
    console.error('Log write failed:', err);
  }

  res.json({
    success: true,
    message: 'Notification deleted successfully',
  });
});

module.exports = {
  createNotification,
  getNotifications,
  getNotification,
  updateNotification,
  deleteNotification,
};
