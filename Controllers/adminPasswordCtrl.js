const crypto = require('crypto');
const asyncHandler = require('express-async-handler');
const { Resend } = require('resend');
const Admin = require('../Models/fortuneAdminModel');
const { hashPassword } = require('../Utils/adminPassword');

const resend = new Resend(process.env.EMRAN_RESEND_API_KEY);
const SITE = (process.env.ADMIN_URL || 'https://emran-admin.vercel.app').replace(/\/$/, '');
const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');
const SENT = 'If that email belongs to an admin, a reset link has been sent. It expires in 30 minutes.';

const forgotPassword = asyncHandler(async (req, res) => {
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!email) { res.status(400); throw new Error('Email is required'); }
  const admin = await Admin.findOne({ email });
  if (admin) {
    const token = crypto.randomBytes(32).toString('hex');
    await Admin.updateOne({ _id: admin._id }, {
      passwordResetToken: sha256(token),
      passwordResetExpires: new Date(Date.now() + 30 * 60 * 1000),
    });
    const link = `${SITE}/reset-password/${token}`;
    try {
      const result = await resend.emails.send({
        from: 'EMRAN Admin <noreply@emran.center>',
        to: [admin.email],
        subject: 'Reset your EMRAN admin password',
        html: `<p>Hello,</p><p>Use this link to choose a new admin password. It works once and expires in 30 minutes.</p>
               <p><a href="${link}">Reset my password</a></p><p>If you did not ask for this, ignore this email.</p>`,
      });
      if (result?.error) console.error('Admin reset email error:', result.error.message);
    } catch (err) { console.error('Admin reset email error:', err.message || err); }
  }
  res.json({ success: true, message: SENT });   // same answer either way, so emails can't be probed
});

const resetPassword = asyncHandler(async (req, res) => {
  const { token, password } = req.body;
  if (typeof token !== 'string' || typeof password !== 'string') { res.status(400); throw new Error('Token and password are required'); }
  if (password.length < 8 || Buffer.byteLength(password) > 72) { res.status(400); throw new Error('Password must be 8 to 72 characters'); }
  // Match and clear the token in one step, so a link can only ever be used once
  const admin = await Admin.findOneAndUpdate(
    { passwordResetToken: sha256(token), passwordResetExpires: { $gt: new Date() } },
    { $set: { password: await hashPassword(password) }, $unset: { passwordResetToken: 1, passwordResetExpires: 1 } },
  );
  if (!admin) { res.status(400); throw new Error('This reset link is invalid or has expired. Request a new one.'); }
  res.json({ success: true, message: 'Password changed. You can now sign in.' });
});

module.exports = { forgotPassword, resetPassword };
