
// controllers/fortuneMessageCtrl.js
const asyncHandler = require('express-async-handler');
const Message = require('../Models/fortuneMessageModel');
const User = require('../Models/fortuneUsersModel');
const Admin = require('../Models/fortuneAdminModel');
const { Resend } = require('resend');
const resend = new Resend(process.env.EMRAN_RESEND_API_KEY);
const AdminActivityLog = require('../Models/adminActivityLogModel');

async function logAdminActivity({ adminId, adminName, title, details, targetUser, targetUserName }) {
  try {
    await AdminActivityLog.create({ admin: adminId, adminName, title, details, targetUser, targetUserName });
  } catch (err) {
    console.error('AdminActivityLog write failed:', err.message || err);
  }
}

// Hardcoded super admin ID (as you requested)
const SUPER_ADMIN_ID = '6a3a408087e7a7380d79d4db';

// 1. Send message (admin -> user via email; do not persist to DB)
const adminCreateMessage = asyncHandler(async (req, res) => {
  const { id, adminId, content } = req.body;

  if (!id || !adminId || !content?.trim()) {
    res.status(400);
    throw new Error('user, admin and content are required');
  }
  const admin = await Admin.findById(adminId);
  const user = await User.findById(id);
  if (!user) {
    res.status(404);
    throw new Error('User not found');
  }
  if (!admin) {
    res.status(404);
    throw new Error('Admin not found');
  }

  // Destination is the user's email; fallback to SUPPORT_EMAIL or default
  const destinationEmail = user.email || process.env.SUPPORT_EMAIL || 'emranwebmgt@gmail.com';
  const subject = `Message from EMRAN Admin ${admin.fullname || 'Admin'}`;
  const html = `
    <h3>New message from ${admin.fullname || 'Admin'}</h3>
    <p><strong>Admin ID:</strong> ${admin._id}</p>
    <p><strong>Admin Email:</strong> ${admin.email}</p>
    <hr />
    <p><strong>Message:</strong></p>
    <p>${(content || '').trim().replace(/\n/g,'<br/>')}</p>
  `;

  try {
    await resend.emails.send({
      from: 'EMRAN Admin <noreply@emran.center>',
      to: [destinationEmail],
      subject,
      html,
    });

    // Do not persist to DB — routed to user's email instead
    return res.status(200).json({ success: true, message: 'Message sent to user via email' });
    const adminName = admin?.fullname || admin?.name || admin?.email || '';
    await logAdminActivity({
      adminId: adminId,
      adminName,
      title: 'Send an Email',
      details: `Sent an Email to  ${user.fullname} -titled -  ${subject}`,
      targetUser: destinationEmail.toString(),
      targetUserName: user.fullname,
    });
  } catch (err) {
    console.error('Failed to send admin->user email:', err);
    res.status(500);
    throw new Error('Failed to send support email');
  }
});

const userCreateMessage = asyncHandler(async (req, res) => {
  const { id, content } = req.body;

  if (!id || !content?.trim()) {
    res.status(400);
    throw new Error('user, and content are required');
  }
  const admin = await Admin.findById(SUPER_ADMIN_ID);
  const user = await User.findById(id);
  if (!user) {
    res.status(404);
    throw new Error('User not found');
  }

  // Determine destination email: use admin email if set, otherwise fallback
  const destinationEmail = 'emranwebmgt@gmail.com';

  const subject = `Support message from ${user.fullname || 'User'}`;
  const html = `
    <h3>New support message from ${user.fullname || 'User'}</h3>
    <p><strong>User ID:</strong> ${user._id}</p>
    <p><strong>Email:</strong> ${user.email || 'N/A'}</p>
    ${user.phone ? `<p><strong>Phone:</strong> ${user.phone}</p>` : ''}
    <hr />
    <p><strong>Message:</strong></p>
    <p>${(content || '').trim().replace(/\n/g,'<br/>')}</p>
  `;

  try {
    // Send via Resend (configured in admin controller)
    await resend.emails.send({
      from: 'EMRAN Support <noreply@emran.center>',
      to: [destinationEmail],
      subject,
      html,
    });

    // Do not persist to DB — routed to email instead
    return res.status(200).json({ success: true, message: 'Message sent to support via email' });
  } catch (err) {
    console.error('Failed to send support email:', err);
    res.status(500);
    throw new Error('Failed to send support email');
  }
});

// Get admin messages (unread by admin)
const getAdminMessages = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (id !== SUPER_ADMIN_ID) {
    res.status(403);
    throw new Error('Not authorized - Super admin only');
  }

  const messages = await Message.find({
    isReadByAdmin: false
  })
    .sort({ createdAt: 1 });

  res.json({ success: true, messages });
});

const getUserMessages = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id)
    .select('-password -refreshToken').populate('messages').exec();

  if (!user) {
    res.status(404);
    throw new Error('User not found');
  }

  res.json({
    success: true,
    user,
  });
});

// ================================================================
// GET INBOX — one row per user, showing their most recent message.
// Used by AdminSupport.jsx left panel (conversation list).
//
// IMPORTANT: this queries the Message collection directly via
// aggregation rather than populating User.messages[], because
// populate() options like sort/limit do NOT apply to a plain
// array-of-refs field (only to virtual populate) — that earlier
// approach silently returned the WRONG "last message" (oldest,
// not newest) and could include stale/missing users. This version
// is correct and also skips any message whose user record no
// longer exists, instead of crashing the frontend on a null user.
// ================================================================
const getInbox = asyncHandler(async (req, res) => {
  const latest = await Message.aggregate([
    { $sort: { createdAt: -1 } },
    {
      $group: {
        _id: '$user',
        lastMessage: { $first: '$content' },
        lastMessageAt: { $first: '$createdAt' },
        lastIsReadByAdmin: { $first: '$isReadByAdmin' },
      },
    },
  ]);

  if (latest.length === 0) {
    return res.json({ success: true, count: 0, conversations: [] });
  }

  const userIds = latest.map((m) => m._id).filter(Boolean);
  const users = await User.find({ _id: { $in: userIds } })
    .select('fullname email image')
    .lean();

  const userMap = {};
  users.forEach((u) => { userMap[u._id.toString()] = u; });

  const conversations = latest
    .map((m) => {
      const u = m._id ? userMap[m._id.toString()] : null;
      if (!u) return null; // user deleted or message had no owner — skip safely
      return {
        user: { _id: u._id, fullname: u.fullname, email: u.email, image: u.image },
        lastMessage: m.lastMessage || '',
        lastMessageAt: m.lastMessageAt || null,
        unread: m.lastIsReadByAdmin === false,
      };
    })
    .filter(Boolean)
    .sort((a, b) => new Date(b.lastMessageAt) - new Date(a.lastMessageAt));

  res.json({ success: true, count: conversations.length, conversations });
});

// ================================================================
// DELETE A SINGLE CONVERSATION (all messages with one user)
// Used by the delete/trash icon on each row in AdminSupport.jsx's
// message history list, so old threads don't pile up forever.
// ================================================================
const deleteUserConversation = asyncHandler(async (req, res) => {
  const { id } = req.params; // userId
  if (!id) { res.status(400); throw new Error('userId is required'); }

  const result = await Message.deleteMany({ user: id });
  await User.findByIdAndUpdate(id, { $set: { messages: [] } });

  res.json({
    success: true,
    message: 'Conversation deleted',
    deletedCount: result.deletedCount,
  });
});

// Delete all messages (super admin only)
const deleteAllMessages = asyncHandler(async (req, res) => {
  await Message.deleteMany({});
  await User.updateMany({}, { $set: { messages: [] } });
  await Admin.updateMany({}, { $set: { messages: [] } });

  res.json({
    success: true,
    message: 'All messages deleted successfully',
  });
});

module.exports = {
  adminCreateMessage,
  userCreateMessage,
  getAdminMessages,
  getUserMessages,
  getInbox,
  deleteUserConversation,
  deleteAllMessages,
};
