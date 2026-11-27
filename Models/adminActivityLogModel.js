const mongoose = require('mongoose');

const adminActivityLogSchema = new mongoose.Schema({
  admin: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
  adminName: { type: String },
  targetUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  targetUserName: { type: String },
  title: { type: String, required: true },
  details: { type: String },
}, { timestamps: true });

module.exports = mongoose.model('AdminActivityLog', adminActivityLogSchema);
