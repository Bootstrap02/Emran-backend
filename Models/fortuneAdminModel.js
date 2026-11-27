// Models/adminModel.js — UPDATED SCHEMA
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const crypto = require('crypto');

const adminSchema = new mongoose.Schema({
  fullname: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true, minlength: 8 },
  role: { type: String, default: 'admin', enum: ['admin', 'superadmin'] },
 image: [],
  // NEW: Pending approvals array
  pendingApprovals: [{
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    fullname: { type: String, required: true },
    email: { type: String, required: true },
    phone: { type: String, required: true },
  requestedAt: { type: Date, default: Date.now },
  }],
  paymentApprovals: [{
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    fullname: { type: String, required: true },
    email: { type: String, required: true },
    phone: { type: String, required: true },
    paymentToken: { type: String, required: true },
    year: { type: Boolean },
  requestedAt: { type: Date, default: Date.now },
  }],

  messages: [{ type: mongoose.Schema.Types.ObjectId, ref: 'FortuneMessage' }],
  notifications: [{ type: mongoose.Schema.Types.ObjectId, ref: 'FortuneNotification' }],
  alerts: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Alert' }],

  permissions: {
    type: [String],
    default: ['approve_users', 'manage_dues', 'send_messages'],
  },

  // Password reset (optional)
  passwordResetToken: String,
  passwordResetExpires: Date,
}, { timestamps: true });

// // Hash password before saving
// adminSchema.pre('save', async function (next) {
//   if (!this.isModified('password')) return next();
//   this.password = await bcrypt.hash(this.password, 12);
//   next();
// });

// Password comparison method
adminSchema.methods.correctPassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

module.exports = mongoose.model('Admin', adminSchema);