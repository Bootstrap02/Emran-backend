

const Admin = require('../Models/fortuneAdminModel');
const User  = require('../Models/fortuneUsersModel');
const asyncHandler = require('express-async-handler');
const { Resend } = require('resend');
const jwt = require('jsonwebtoken');
const AdminActivityLog = require('../Models/adminActivityLogModel');
const fs = require('fs');
const { parseDateOnly } = require('../Utils/dateOnly');
const { isUnderMinAge, MIN_AGE_MESSAGE, MIN_MEMBER_AGE, latestAllowedDob } = require('../Utils/ageRule');
const path = require('path');
const { generateMilestoneCertificate } = require('../Utils/milestoneCertificate');

// Only members turning THIS age receive the Certificate of Milestone Age Celebration.
// Other milestone ages (70, 90, 100) still get the benefit mention and CC, but no certificate.
const CERTIFICATE_AGE = 80;
let findOfficer = async () => null;   // used only to sign the welcome email with the current President's name
try { ({ findOfficer } = require('../Utils/officers')); } catch (e) { /* Utils/officers.js not present — the template's default name is used */ }

const { isHashed, checkPassword, hashPassword } = require('../Utils/adminPassword');
const resend = new Resend(process.env.EMRAN_RESEND_API_KEY);
const SUPER_ADMIN_ID = '6a3a408087e7a7380d79d4db';
const generateAdminToken = (id) => jwt.sign({ id, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '3h' });

// Helper to write admin activity logs (best-effort, do not fail the request)
async function logAdminActivityEntry({ req, title, details, targetUser, targetUserName }) {
  try {
    const adminId = req?.body?.adminId || req?.params?.adminId || req?.query?.adminId || req?.headers['x-admin-id'] || null;
    if (!adminId) return;   // no admin on this request (e.g. the member site) — nothing to log, and a log entry requires one
    let adminName = req?.body?.adminName || req?.query?.adminName || '';
    // Always store a readable admin name so the activity-log page can label every admin
    if (adminId && !adminName) {
      const a = await Admin.findById(adminId).select('fullname').lean();
      adminName = a?.fullname || '';
    }
    await AdminActivityLog.create({ admin: adminId, adminName, title, details, targetUser: targetUser || null, targetUserName: targetUserName || '' });
  } catch (err) {
    console.error('AdminActivityLog write failed:', err.message || err);
  }
}

/* ── helpers ── */
const president = "Adebiyi Aderinto";

const paymentEmail = (user) => `
  <h2>Congratulations!</h2>
  <p>Dear ${user.fullname},</p>
  <p>Your EMRAN signup request has been approved. Please make payment:</p>
  <ul>
    <li><strong>Registration Fee:</strong> ₦40,000</li>
    <li><strong>Annual Dues:</strong> ₦40,000</li>
    <li><strong>Bank:</strong> UBA</li>
    <li><strong>Account Name:</strong> EXXONMOBIL RETIREES ASSOCIATION OF NIGERIA</li>
    <li><strong>Account Number:</strong> 1028320811</li>
  </ul>
  <p>After you have made the transfer, click the button below, search for your name, and upload your transfer receipt (a photo/screenshot or a PDF). If you do not have a receipt, you can enter the 6-digit transaction code instead &mdash; either one is enough.</p>
  <a href="https://emran.center/duespayment" style="background:#E30613;color:white;padding:15px 30px;text-decoration:none;border-radius:8px;display:inline-block;">
    Upload Receipt / Confirm Payment
  </a>
  <br/><br/>
  <p>Warm regards,<br />
  <strong>${president}</strong><br />
  President, EMRAN</p>`;

const approvedEmail = (user) => `
  <h2>Congratulations!</h2>
  <p>Dear ${user.fullname},</p>
  <p>Your EMRAN payment has been confirmed. You can now log in and enjoy your membership.</p>
  <a href="${process.env.FRONTEND_URL}/dashboard" style="background:#E30613;color:white;padding:15px 30px;text-decoration:none;border-radius:8px;display:inline-block;">
    Go to Dashboard
  </a>
  <br/><br/>
  <p>Warm regards,<br />
  <strong>${president}</strong><br />
  President, EMRAN</p>`;

const welcomeEmail = (user, presidentName = president) => `
  <h2>Welcome to EMRAN!</h2>
  <p>Dear ${user.fullname},</p>
  <p>On behalf of the Executive Committee and members of the <strong>ExxonMobil Retirees Association of Nigeria (EMRAN)</strong>, we are delighted to warmly welcome you to our association.</p>
  <p>We are pleased to have you join our community of distinguished retirees. EMRAN provides a platform for fellowship, networking, information sharing, and continued engagement among former ExxonMobil employees. We believe your membership will further enrich our association, and we look forward to your active participation in our programs and activities.</p>
  <p>To get started, please visit our members' portal by clicking the button below:</p>
  <p>
    <a href="${process.env.FRONTEND_URL || 'https://emran.center'}" style="background:#E30613;color:#ffffff;padding:15px 30px;text-decoration:none;border-radius:8px;display:inline-block;font-weight:bold;">
      Visit Members' Portal
    </a>
  </p>
  <p>Once there, sign in to your account to view and update your profile information, access member resources, and stay informed about association news and upcoming events.</p>
  <p>Should you require any assistance accessing your account or navigating the portal, please do not hesitate to contact us.</p>
  <p>Once again, welcome to the ExxonMobil Retirees Association of Nigeria. We look forward to your participation and contribution to the continued growth and success of our association.</p>
  <br />
  <p>Warm regards,<br />
  <strong>${presidentName}</strong><br />
  President, EMRAN</p>`;
/* Note: Make sure to CC emranannuitants@gmail.com when sending the welcomeEmail */

/* ================================================================
   ADMIN CRUD
================================================================ */
const createAdmin = asyncHandler(async (req, res) => {
  const { fullname, email, password } = req.body;
  if (!fullname || !email || !password) { res.status(400); throw new Error('All fields are required'); }
  const exists = await Admin.findOne({ email });
  if (exists) { res.status(400); throw new Error('Admin already exists'); }
  const admin = await Admin.create({ fullname, email, password: await hashPassword(password) });
  // Log admin creation (best-effort)
  res.status(201).json({ success: true, message: 'Admin created successfully', admin: { id: admin._id, fullname: admin.fullname, email: admin.email } });
});

const loginAdmin = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) { res.status(400); throw new Error('Email and password are required'); }
  const admin = await Admin.findOne({ email });
  if (!admin || !(await checkPassword(password, admin.password))) { res.status(401); throw new Error('Invalid email or password'); }
  // Old accounts still hold a plain-text password: replace it with a hash now that we know it is right.
  if (!isHashed(admin.password)) {
    await Admin.updateOne({ _id: admin._id }, { password: await hashPassword(password) });
  }
  admin.lastLogin = new Date();
  await Admin.updateOne({ _id: admin._id }, { lastLogin: admin.lastLogin });
  const token = generateAdminToken(admin._id);
  // Log admin login
  logAdminActivityEntry({ req, title: 'loginAdmin', details: `Admin ${admin.email} logged in`, targetUser: admin._id, targetUserName: admin.fullname }).catch(() => {});
  // _id AND id: the admin site's menu links and payment pages read _id, other code reads id — send both.
  res.json({ success: true, token, admin: { _id: admin._id, id: admin._id, fullname: admin.fullname, email: admin.email, role: admin.role, profilePic: admin.image, lastLogin: admin.lastLogin } });
});

const getAllAdmins = asyncHandler(async (req, res) => {
  const admins = await Admin.find().select('-password');
  // Log list retrieval
  logAdminActivityEntry({ req, title: 'getAllAdmins', details: `Fetched all admins`, targetUser: null }).catch(() => {});
  res.json({ success: true, admins });
});

const updateAdmin = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { fullname, email, profilePic } = req.body;
  const admin = await Admin.findById(id);
  if (!admin) { res.status(404); throw new Error('Admin not found'); }
  if (email && email !== admin.email) {
    const emailExists = await Admin.findOne({ email });
    if (emailExists) { res.status(400); throw new Error('Email already in use'); }
  }
  admin.fullname   = fullname   || admin.fullname;
  admin.email      = email      || admin.email;
  admin.profilePic = profilePic || admin.profilePic;
  const updated = await admin.save();
  // Log admin update
  logAdminActivityEntry({ req, title: 'updateAdmin', details: `Updated admin ${id}`, targetUser: updated._id, targetUserName: updated.fullname }).catch(() => {});
  res.json({ success: true, admin: { id: updated._id, fullname: updated.fullname, email: updated.email } });
});

const deleteAdmin = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const admin = await Admin.findById(id);
  if (!admin) { res.status(404); throw new Error('Admin not found'); }
  await Admin.findByIdAndDelete(id);
  // Log admin deletion
  logAdminActivityEntry({ req, title: 'deleteAdmin', details: `Deleted admin ${id}`, targetUser: id }).catch(() => {});
  res.json({ success: true, message: 'Admin deleted successfully' });
});

const getAdmin = asyncHandler(async (req, res) => {
  const admin = await Admin.findById(SUPER_ADMIN_ID).select('-password -refreshToken');
  if (!admin) { res.status(404); throw new Error('Admin not found'); }
  // Log super admin retrieval
  logAdminActivityEntry({ req, title: 'getAdmin', details: `Retrieved super admin`, targetUser: admin._id, targetUserName: admin.fullname }).catch(() => {});
  res.json({ success: true, admin });
});

/* ================================================================
   SIGNUP APPROVALS
================================================================ */
const approveSignup = asyncHandler(async (req, res) => {
  const { userId } = req.body;
  const user = await User.findById(userId);
  if (!user) { res.status(404); throw new Error('User not found'); }
  if (user.role !== 'prospect') { res.status(400); throw new Error('User is not pending approval'); }
  user.role = 'prospectiveMember';
  user.signupApproved = true;
  user.signupDisapproved = false;
  await user.save();
  const superAdmin = await Admin.findById(SUPER_ADMIN_ID);
  if (superAdmin) {
    superAdmin.pendingApprovals = superAdmin.pendingApprovals.filter(a => a.userId.toString() !== userId.toString());
    await superAdmin.save();
  }
  try { await resend.emails.send({ from: 'EMRAN Admin <noreply@emran.center>', to: [user.email], cc: ['emranannuitants@gmail.com'],  subject: 'EMRAN Signup Approved', html: paymentEmail(user) }); }
  catch (err) { console.error('Email error:', err); }
  // Log approval
  logAdminActivityEntry({ req, title: 'approveSignup', details: `Approved signup for user ${userId}`, targetUser: userId, targetUserName: user.fullname }).catch(() => {});
  res.json({ success: true, message: 'User approved successfully' });
});

const disapproveSignup = asyncHandler(async (req, res) => {
  const { userId } = req.body;
  const user = await User.findById(userId);
  if (!user) { res.status(404); throw new Error('User not found'); }
  user.signupDisapproved = true;
  user.signupApproved = false;
  await user.save();
  const superAdmin = await Admin.findById(SUPER_ADMIN_ID);
  if (superAdmin) {
    superAdmin.pendingApprovals = superAdmin.pendingApprovals.filter(a => a.userId.toString() !== userId.toString());
    await superAdmin.save();
  }
  // Log disapproval
  logAdminActivityEntry({ req, title: 'disapproveSignup', details: `Disapproved signup for user ${userId}`, targetUser: userId, targetUserName: user.fullname }).catch(() => {});
  res.json({ success: true, message: 'User disapproved successfully' });
});

const resendPaymentEmail = asyncHandler(async (req, res) => {
  const { id } = req.body;
  const user = await User.findById(id);
  if (!user) { res.status(404); throw new Error('User not found'); }
  try { await resend.emails.send({ from: 'EMRAN Admin <noreply@emran.center>', to: [user.email], cc: ['emranannuitants@gmail.com'],  subject: 'EMRAN Signup Approved', html: paymentEmail(user) }); }
  catch (err) { console.error('Email error:', err); }
  // Log resend payment email
  logAdminActivityEntry({ req, title: 'resendPaymentEmail', details: `Resent payment email to user ${id}`, targetUser: id }).catch(() => {});
  res.json({ success: true, message: 'Email sent successfully' });
});

const resendWelcomeEmail = asyncHandler(async (req, res) => {
  const { id } = req.body;
  const user = await User.findById(id);
  if (!user) { res.status(404); throw new Error('User not found'); }
  try { await resend.emails.send({ from: 'EMRAN Admin <noreply@emran.center>', to: [user.email], cc: ['emranannuitants@gmail.com'], subject: 'EMRAN Payment Confirmed', html: approvedEmail(user) }); }
  catch (err) { console.error('Email error:', err); }
  // Log resend welcome email
  logAdminActivityEntry({ req, title: 'resendWelcomeEmail', details: `Resent welcome/approval email to user ${id}`, targetUser: id }).catch(() => {});
  res.json({ success: true, message: 'Email sent successfully' });
});

const sendWelcomeEmail = asyncHandler(async (req, res) => {
  const { id } = req.body;
  const user = await User.findById(id);
  if (!user) { res.status(404); throw new Error('User not found'); }
  if (!user.email) { res.status(400); throw new Error('This member has no email address on file'); }

  // Sign the email with whoever holds the President position now (falls back to the name in the template)
  let presidentName;
  try { presidentName = (await findOfficer('president'))?.fullname; } catch (e) { presidentName = undefined; }

  try {
    const result = await resend.emails.send({
      from: 'EMRAN Admin <noreply@emran.center>',
      to: [user.email],
      cc: ['emranannuitants@gmail.com'],
      subject: 'Welcome to EMRAN',
      html: welcomeEmail(user, presidentName),
    });
    if (result && result.error) throw new Error(result.error.message || 'Email provider rejected the message');
  } catch (err) {
    console.error('Welcome email error:', err.message || err);
    res.status(502);
    throw new Error('The welcome email could not be sent. Please try again.');
  }

  // Log welcome email send
  logAdminActivityEntry({ req, title: 'sendWelcomeEmail', details: `Sent welcome email to user ${id}`, targetUser: id, targetUserName: user.fullname }).catch(() => {});
  res.json({ success: true, message: `Welcome email sent to ${user.email}` });
});

// ── Payment Confirmation email ───────────────────────────────────────────────
// The message the admin's "Send Payment Confirmation" button sends: a table of every payment on the member's record
// (registration fee + each paid dues year, with the amounts recorded). It is ALSO what a member receives when an
// admin approves their next-year (e.g. 2027) dues payment, so both use this one function.
const paymentConfirmationRows = (user) => {
  const rows = [];
  if (user.registration?.payment) rows.push(['Registration fee', user.registration.amount]);
  [...(user.dues || new Map())].sort(([a], [b]) => a.localeCompare(b))
    .forEach(([year, d]) => { if (d?.payment) rows.push([`${year} annual dues`, d.amount]); });
  return rows;
};

// Sends the email; THROWS if the email provider rejects it. Callers decide how to report that.
const sendPaymentConfirmationEmail = async (user) => {
  const naira = (n) => (n > 0 ? `\u20a6${Number(n).toLocaleString('en-NG')}` : '-');
  const rows = paymentConfirmationRows(user);

  let presidentName;
  try { presidentName = (await findOfficer('president'))?.fullname; } catch (e) { presidentName = undefined; }

  const result = await resend.emails.send({
    from: 'EMRAN Admin <noreply@emran.center>',
    to: [user.email],
    cc: ['emranannuitants@gmail.com'],
    subject: 'EMRAN Payment Confirmation',
    html: `<h2>Payment Confirmation</h2>
        <p>Dear ${user.fullname},</p>
        <p>This confirms the following payments on your EMRAN record:</p>
        <table cellpadding="8" border="1" style="border-collapse:collapse;">
          ${rows.map(([label, amount]) => `<tr><td>${label}</td><td>${naira(amount)}</td></tr>`).join('')}
        </table>
        <p>Thank you.</p>
        <p>Warm regards,<br /><strong>${presidentName || president}</strong><br />President, EMRAN</p>`,
  });
  if (result?.error) throw new Error(result.error.message || 'Email provider rejected the message');
};

// Button "Send Payment Confirmation": emails the member the payments we have on record for them
const sendPaymentConfirmation = asyncHandler(async (req, res) => {
  const { id } = req.body;
  const user = await User.findById(id);
  if (!user) { res.status(404); throw new Error('User not found'); }
  if (!user.email) { res.status(400); throw new Error('This member has no email address on file'); }
  if (!paymentConfirmationRows(user).length) { res.status(400); throw new Error('No payment is recorded for this member yet'); }

  try {
    await sendPaymentConfirmationEmail(user);
  } catch (err) {
    console.error('Payment confirmation email error:', err.message || err);
    res.status(502);
    throw new Error('The payment confirmation email could not be sent. Please try again.');
  }

  logAdminActivityEntry({ req, title: 'sendPaymentConfirmation', details: `Sent payment confirmation to user ${id}`, targetUser: id, targetUserName: user.fullname }).catch(() => {});
  res.json({ success: true, message: `Payment confirmation email sent to ${user.email}` });
});

/* ================================================================
   PAYMENT APPROVALS
================================================================ */
// Remove a user's pending payment request(s) and clear their payment token.
// Uses updateOne so a validation quirk on an old user record can never block the clean-up.
const removePaymentRequest = async (userId) => {
  const superAdmin = await Admin.findById(SUPER_ADMIN_ID);
  if (superAdmin) {
    superAdmin.paymentApprovals = superAdmin.paymentApprovals.filter(a => a.userId.toString() !== userId.toString());
    await superAdmin.save();
  }
  await User.updateOne({ _id: userId }, { $set: { paymentToken: '' }, $unset: { paymentReceipt: '', paymentAmount: '' } });
};

// The request is stale because the payment was already recorded (usually an admin updated the user manually).
// Instead of an error, delete the request and tell the admin page to drop the row.
const staleRequestResponse = async (req, res, user, userId, label) => {
  await removePaymentRequest(userId);
  logAdminActivityEntry({ req, title: 'removeStalePaymentRequest', details: `${label} was already recorded for user ${userId} — pending request deleted`, targetUser: userId, targetUserName: user.fullname }).catch(() => {});
  return res.json({
    success: true,
    alreadyRecorded: true,
    requestRemoved: true,
    message: `${label} was already recorded for ${user.fullname}, so this request has been deleted.`,
  });
};

const approvePayment = asyncHandler(async (req, res) => {
  const { userId } = req.body;
  const user = await User.findById(userId);
  if (!user) { res.status(404); throw new Error('User not found'); }
  if (user.role !== 'prospectiveMember') { res.status(400); throw new Error('User is not pending payment approval'); }
  user.role = 'member';
  user.paymentToken = '';
  user.paymentReceipt = undefined;   // pending receipt handled — clear it with the token
  user.paymentAmount = undefined;    // ...and the pending amount
  await user.save();
  const superAdmin = await Admin.findById(SUPER_ADMIN_ID);
  if (superAdmin) { superAdmin.paymentApprovals = superAdmin.paymentApprovals.filter(a => a.userId.toString() !== userId.toString()); await superAdmin.save(); }
  try { await resend.emails.send({ from: 'EMRAN Admin <noreply@emran.center>', to: [user.email], subject: 'EMRAN Payment Approved', html: approvedEmail(user) }); }
  catch (err) { console.error('Email error:', err); }
  // Log payment approval
  logAdminActivityEntry({ req, title: 'approvePayment', details: `Approved payment for user ${userId}`, targetUser: userId, targetUserName: user.fullname }).catch(() => {});
  res.json({ success: true, message: 'User approved successfully' });
});

const approvePaymentCurrentYear = asyncHandler(async (req, res) => {
  const { userId } = req.body;
  const user = await User.findById(userId);
  if (!user) { res.status(404); throw new Error('User not found'); }
  const currentYear = new Date().getFullYear().toString();
  // Already paid for this year (e.g. updated manually)? Then the request is stale -> delete it.
  if (user.dues.get(currentYear)?.payment === true) return staleRequestResponse(req, res, user, userId, `Dues for ${currentYear}`);
  if (user.dues.has(currentYear)) return res.status(400).json({ message: `Dues already recorded for ${currentYear}` });
  if (user.role !== 'prospectiveMember') { res.status(401); throw new Error('User is not pending approval'); }

  user.dues.set(currentYear, { payment: true, amount: 40000, dueDate: new Date(new Date().getFullYear() + 1, 0, 31), updatedAt: new Date() });
  // FIX 1: markModified is required for Mongoose Map — without it Mongoose
  // silently skips saving the Map changes to MongoDB
  user.markModified('dues');

  user.registration = { payment: true, amount: 40000, dueDate: new Date() };
  user.role = 'member';
  user.paymentToken = '';
  user.paymentReceipt = undefined;   // pending receipt handled — clear it with the token
  user.paymentAmount = undefined;    // ...and the pending amount
  user.isVerified = true;
  await user.save();

  const superAdmin = await Admin.findById(SUPER_ADMIN_ID);
  if (superAdmin) { superAdmin.paymentApprovals = superAdmin.paymentApprovals.filter(a => a.userId.toString() !== userId.toString()); await superAdmin.save(); }
  try { await resend.emails.send({ from: 'EMRAN Admin <noreply@emran.center>', to: [user.email], cc: ['emranannuitants@gmail.com'], subject: 'EMRAN Payment Approved', html: approvedEmail(user) }); }
  catch (err) { console.error('Email error:', err); }
  // Log payment approval for current year
  logAdminActivityEntry({ req, title: 'approvePaymentCurrentYear', details: `Approved payment for ${currentYear} for user ${userId}`, targetUser: userId, targetUserName: user.fullname }).catch(() => {});
  res.json({ success: true, message: `Payment approved for ${currentYear}` });
});


const approvePaymentNextYear = asyncHandler(async (req, res) => {
  const { userId } = req.body;
  const user = await User.findById(userId);
  if (!user) { res.status(404); throw new Error('User not found'); }
  
  const nextYear = (new Date().getFullYear() + 1).toString();

  // Already paid for next year (e.g. an admin updated the user manually)? The request is stale -> delete it.
  if (user.dues.get(nextYear)?.payment === true) return staleRequestResponse(req, res, user, userId, `Dues for ${nextYear}`);

  if (user.role !== 'member') { 
    res.status(401); 
    throw new Error('User is not a member'); 
  }

  // The amount the member said they paid (entered on the Dues Payment page). Requests made before that field existed
  // have no amount, so they keep the old default of 40,000.
  const superAdmin = await Admin.findById(SUPER_ADMIN_ID);
  const pending = superAdmin?.paymentApprovals?.find(a => a.userId.toString() === userId.toString());
  const paid = Number(pending?.amount ?? user.paymentAmount);
  const paidAmount = Number.isFinite(paid) && paid > 0 ? paid : 40000;

  // Check if dues exists for next year
  if (user.dues.has(nextYear)) {
    
    // Dues exists but payment is false - update it
    const existingDues = user.dues.get(nextYear);
    existingDues.payment = true;
    existingDues.amount = paidAmount;
    existingDues.updatedAt = new Date();   // stamp the payment date explicitly (the member's Dues page shows this date)
    // Keep existing dueDate or set a new one
    if (!existingDues.dueDate) {
      existingDues.dueDate = new Date(new Date().getFullYear() + 2, 0, 31);
    }
    user.dues.set(nextYear, existingDues);
  } else {
    // Dues doesn't exist - create new entry
    user.dues.set(nextYear, { 
      payment: true, 
      amount: paidAmount, 
      dueDate: new Date(new Date().getFullYear() + 2, 0, 31), updatedAt: new Date() 
    });
  }
  
  // markModified required for every Map mutation
  user.markModified('dues');
  user.paymentToken = '';
  user.paymentReceipt = undefined;   // pending receipt handled — clear it with the token
  user.paymentAmount = undefined;    // ...and the pending amount
  await user.save();

  if (superAdmin) { 
    superAdmin.paymentApprovals = superAdmin.paymentApprovals.filter(a => a.userId.toString() !== userId.toString()); 
    await superAdmin.save(); 
  }
  
  // Next-year dues (e.g. 2027): send the PAYMENT CONFIRMATION message (the same one as the "Send Payment Confirmation"
  // button) with the amounts on record. The normal approval/welcome email is still used for a new member's first payment.
  try { 
    await sendPaymentConfirmationEmail(user);
  } catch (err) { 
    console.error('Email error (payment confirmation):', err.message || err); 
  }
  
  // Log payment approval for next year
  logAdminActivityEntry({ req, title: 'approvePaymentNextYear', details: `Approved payment for ${nextYear} for user ${userId} (amount recorded: ${paidAmount})`, targetUser: userId, targetUserName: user.fullname }).catch(() => {});
  res.json({ success: true, message: `Payment approved for ${nextYear}` });
});
const disapprovePayment = asyncHandler(async (req, res) => {
  const { userId } = req.body;
  const user = await User.findById(userId);
  if (!user) { res.status(404); throw new Error('User not found'); }

  // Was this payment already recorded for the year the request is about? (request.year === true -> next year)
  const superAdmin = await Admin.findById(SUPER_ADMIN_ID);
  const entry = superAdmin?.paymentApprovals?.find(a => a.userId.toString() === userId.toString());
  const thisYear = new Date().getFullYear();
  const year = String(entry?.year ? thisYear + 1 : thisYear);
  const alreadyRecorded = user.dues.get(year)?.payment === true;

  // Declining always deletes the request (whether or not the payment had been recorded manually)
  await removePaymentRequest(userId);

  logAdminActivityEntry({
    req, title: alreadyRecorded ? 'removeStalePaymentRequest' : 'disapprovePayment',
    details: alreadyRecorded ? `Dues for ${year} were already recorded for user ${userId} — pending request deleted` : `Disapproved payment for user ${userId}`,
    targetUser: userId, targetUserName: user.fullname,
  }).catch(() => {});
  res.json({
    success: true,
    requestRemoved: true,
    alreadyRecorded,
    message: alreadyRecorded
      ? `Dues for ${year} were already recorded for ${user.fullname}, so this request has been deleted.`
      : 'Payment disapproved successfully',
  });
});

/* ================================================================
   DELETE A SPECIFIC DUES YEAR  (NEW ENDPOINT)
   DELETE /mobilcreateadmin/deletedueyear
   Body: { userId, year }
================================================================ */
const deleteDuesYear = asyncHandler(async (req, res) => {
  const { userId, year } = req.body;
  if (!userId || !year) { res.status(400); throw new Error('userId and year are required'); }
  const user = await User.findById(userId);
  if (!user) { res.status(404); throw new Error('User not found'); }
  if (!user.dues.has(year)) return res.status(400).json({ message: `No dues entry found for ${year}` });

  // FIX 2: Actually DELETE the key from the Map, then markModified so Mongoose
  // writes the deletion to MongoDB. Previously only setting payment:false was
  // possible from the UI, and a page reload would re-fetch the "paid" state.
  user.dues.delete(year);
  user.markModified('dues');
  await user.save();

  // Log deletion of dues year
  logAdminActivityEntry({ req, title: 'deleteDuesYear', details: `Deleted dues for year ${year} for user ${userId}`, targetUser: userId }).catch(() => {});

  res.json({ success: true, message: `Dues entry for ${year} deleted successfully` });
});

/* ================================================================
   SEND SUPPORT MESSAGE TO USER EMAIL (ADMIN ACTION)
================================================================ */
const sendSupportMessageToUser = asyncHandler(async (req, res) => {
  const { userId, subject, message, adminName } = req.body;
  if (!userId || !subject || !message) { res.status(400); throw new Error('userId, subject, and message are required'); }
  const user = await User.findById(userId).select('fullname email');
  if (!user) { res.status(404); throw new Error('User not found'); }

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#f9f9f9;padding:30px;border-radius:12px;">
      <div style="background:linear-gradient(90deg,#001F5B,#003494);padding:24px;border-radius:10px 10px 0 0;text-align:center;">
        <h1 style="color:#fff;margin:0;font-size:22px;">EMRAN Secretariat</h1>
        <p style="color:rgba(255,255,255,0.7);margin:6px 0 0;font-size:13px;">Official Message</p>
      </div>
      <div style="background:#fff;padding:28px 32px;border-radius:0 0 10px 10px;border:1px solid #e8ecf4;">
        <p style="font-size:16px;color:#333;">Dear <strong>${user.fullname}</strong>,</p>
        <p style="font-size:15px;color:#333;line-height:1.7;">${message.replace(/\n/g, '<br/>')}</p>
        <hr style="border:none;border-top:1px solid #e8ecf4;margin:24px 0;"/>
        <p style="font-size:13px;color:#7a8499;">Sent by: <strong>${adminName || 'EMRAN Admin'}</strong></p>
        <p style="font-size:13px;color:#7a8499;">
          For further assistance contact
          <a href="mailto:emranannuitants@gmail.com" style="color:#E30613;">emranannuitants@gmail.com</a>
        </p>
      </div>
      <p style="text-align:center;font-size:12px;color:#aab0be;margin-top:16px;">
        © ${new Date().getFullYear()} EMRAN — Advancing Retirees' Welfare
      </p>
    </div>`;

  try {
    const { data, error } = await resend.emails.send({
      from: 'EMRAN Secretariat <noreply@emran.center>',
      to: [user.email],
      subject,
      html,
    });
    if (error) {
      console.error('Resend rejected support email:', error);
      return res.status(500).json({ success: false, message: error.message || 'Email provider rejected the message.' });
    }
    // Log support message sent
    logAdminActivityEntry({ req, title: 'sendSupportMessageToUser', details: `Sent support message to ${user.email}`, targetUser: userId, targetUserName: user.fullname }).catch(() => {});
    res.json({ success: true, message: `Message sent to ${user.email}`, emailId: data?.id });
  } catch (err) {
    console.error('Support email threw exception:', err);
    res.status(500).json({ success: false, message: 'Unexpected error sending email', error: err.message });
  }
});

/* ================================================================
   USER MANAGEMENT
================================================================ */


/* ================================================================
   USER MANAGEMENT
================================================================ */
const updateUserProfile = asyncHandler(async (req, res) => {
  const { id, fullname, surname, email, phone, address, companyAtRetirement, locationOfRetirement, departmentOfRetirement,
    spouse, spousePhone,
    nextOfKin, nextOfKinPhone, nextOfKinEmail, beneficiary, beneficiaryPhone, beneficiaryEmail,
    position, role, isVerified, signupApproved, signupDisapproved, registration, dues } = req.body;
  const user = await User.findById(id);
  if (!user) return res.status(404).json({ message: 'User not found' });

  if (fullname)                user.fullname = fullname;
  // surname is required in the schema, so only apply a real (non-blank) value — never blank it out.
  // (It was never read here before, so admin edits to surname were silently dropped.)
  if (surname !== undefined && String(surname).trim()) user.surname = String(surname).trim();
  if (email && email !== user.email) {
    const emailExists = await User.findOne({ email });
    if (emailExists) return res.status(400).json({ message: 'Email already in use' });
    user.email = email.toLowerCase();
  }
  if (phone)                   user.phone = phone;
  if (address !== undefined)   user.address = address;


  if (req.body.position !== undefined) {
    user.position = position
  }
  // dateOfBirth — must be explicitly handled; the frontend sends it as an ISO date string
  if (req.body.dateOfBirth !== undefined) {
    const dobParsed = parseDateOnly(req.body.dateOfBirth);   // UTC calendar day — no time-zone drift
    if (isUnderMinAge(dobParsed)) return res.status(400).json({ message: MIN_AGE_MESSAGE });   // age rule: 45 minimum
    user.dateOfBirth = dobParsed;
  }
  // debt — editable from admin dues tab
  if (req.body.debt !== undefined) {
    user.debt = Number(req.body.debt) || 0;
  }
  // dateOfRetirement / retirementYear — were never read here, so edits were silently dropped.
  // Accepts a date, or just a year; retirementYear is kept in sync with the date.
  if (req.body.dateOfRetirement !== undefined) {
    const d = parseDateOnly(req.body.dateOfRetirement);
    if (d) {
      user.dateOfRetirement = d;
      user.retirementYear = d.getUTCFullYear();
    } else {
      user.dateOfRetirement = null;
      user.retirementYear = undefined;
    }
  }
  if (req.body.retirementYear !== undefined && req.body.dateOfRetirement === undefined) {
    const y = Number(req.body.retirementYear);
    user.retirementYear = Number.isFinite(y) && y > 0 ? y : undefined;
  }
  // Enum fields: '' is not a valid value, so only apply real selections
  if (companyAtRetirement)     user.companyAtRetirement = companyAtRetirement;
  if (locationOfRetirement)    user.locationOfRetirement = locationOfRetirement;
  // Plain text fields: `!== undefined` so an admin can also correct or clear a value.
  // (spouse / spousePhone were never read here at all, so spouse edits were silently dropped.)
  if (departmentOfRetirement !== undefined) user.departmentOfRetirement = departmentOfRetirement;
  if (spouse !== undefined)                 user.spouse = spouse;
  if (spousePhone !== undefined)            user.spousePhone = spousePhone;
  if (nextOfKin !== undefined)              user.nextOfKin = nextOfKin;
  if (nextOfKinPhone !== undefined)         user.nextOfKinPhone = nextOfKinPhone;
  if (nextOfKinEmail !== undefined)         user.nextOfKinEmail = String(nextOfKinEmail).toLowerCase();
  if (beneficiary !== undefined)            user.beneficiary = beneficiary;
  if (beneficiaryPhone !== undefined)       user.beneficiaryPhone = beneficiaryPhone;
  if (beneficiaryEmail !== undefined)       user.beneficiaryEmail = String(beneficiaryEmail).toLowerCase();
  if (role)                    user.role = role;
  if (typeof signupApproved === 'boolean')    user.signupApproved = signupApproved;
  if (typeof isVerified === 'boolean')    user.isVerified = isVerified;
  if (typeof signupDisapproved === 'boolean') user.signupDisapproved = signupDisapproved;

  if (registration && typeof registration === 'object') {
    user.registration = {
      payment: registration.payment ?? user.registration?.payment ?? false,
      amount:  registration.amount !== undefined ? Number(registration.amount) : (user.registration?.amount ?? 0),
      dueDate: registration.dueDate ? parseDateOnly(registration.dueDate) : user.registration?.dueDate,
    };
  }

  if (dues && typeof dues === 'object') {
    Object.keys(dues).forEach(year => {
      const update = dues[year];
      // FIX 2: Support explicit delete — if the update contains delete:true, remove the year
      if (update.delete === true) {
        user.dues.delete(year);
        return;
      }
      if (!user.dues.has(year)) user.dues.set(year, { payment: false, amount: 0, dueDate: null });
      const existing = user.dues.get(year);
      const was = { payment: existing.payment, amount: existing.amount, due: existing.dueDate ? new Date(existing.dueDate).getTime() : null };
      if (typeof update.payment === 'boolean') existing.payment = update.payment;
      if (update.amount !== undefined)         existing.amount = Number(update.amount);
      if (update.dueDate)                      existing.dueDate = parseDateOnly(update.dueDate);
      // Stamp the date of THIS change (shown as "Date Paid" on the member's Dues page) — only when the record really changed,
      // so saving an unrelated edit does not re-date every year.
      const nowDue = existing.dueDate ? new Date(existing.dueDate).getTime() : null;
      if (existing.payment !== was.payment || existing.amount !== was.amount || nowDue !== was.due) existing.updatedAt = new Date();
      user.dues.set(year, existing);
    });
    // FIX 1 (also needed here): always markModified when dues Map changes
    user.markModified('dues');
  }

  const updatedUser = await user.save();
  // Log profile update
  logAdminActivityEntry({ req, title: 'updateUserProfile', details: `Updated user profile ${id}`, targetUser: id, targetUserName: updatedUser.fullname }).catch(() => {});
  const safeUser = updatedUser.toObject();
  delete safeUser.password; delete safeUser.refreshToken;   // never send the password hash back
  res.json({ success: true, message: 'User updated successfully', user: safeUser });
});


  


const deleteUserAccount = asyncHandler(async (req, res) => {
  const { id } = req.body;
  const user = await User.findById(id);
  if (!user) return res.status(404).json({ message: 'User not found' });
  await User.findByIdAndDelete(id);
  // Log account deletion
  logAdminActivityEntry({ req, title: 'deleteUserAccount', details: `Deleted user account ${id}`, targetUser: id }).catch(() => {});
  res.json({ message: 'Account deleted successfully' });
});

const getAllUsers = asyncHandler(async (req, res) => {
  const users = await User.find().select('-password -refreshToken').sort({ createdAt: -1 });
  // Log retrieval of all users
  logAdminActivityEntry({ req, title: 'getAllUsers', details: `Fetched all users (count: ${users.length})`, targetUser: null }).catch(() => {});
  res.json({ success: true, count: users.length, users });
});

const findUsers = asyncHandler(async (req, res) => {
  const { type, query } = req.query;
  if (!query) { res.status(400); throw new Error('Query parameter is required'); }
  const regexQuery = { $regex: query, $options: 'i' };
  let filter = {};
  if (type === 'email')      filter.email = regexQuery;
  else if (type === 'phone') filter.phone = regexQuery;
  else                       filter.fullname = regexQuery;
  const users = await User.find(filter).select('-password -refreshToken');
  // Log search
  logAdminActivityEntry({ req, title: 'findUsers', details: `Searched users by ${type || 'name/email/phone'} query='${query}'`, targetUser: null }).catch(() => {});
  res.json({ success: true, count: users.length, users });
});

const findUsersByDuesStatus = asyncHandler(async (req, res) => {
  const { paid, year } = req.query;
  if (!year)              return res.status(400).json({ message: 'year query parameter is required' });
  if (paid === undefined) return res.status(400).json({ message: 'paid query parameter is required' });
  const isPaid = paid === 'true' || paid === 'True' || paid === true;
  const query = {};
  query[`dues.${year}.payment`] = isPaid;
  const users = await User.find(query).select('-password -refreshToken -__v').lean();
  // Log dues status search
  logAdminActivityEntry({ req, title: 'findUsersByDuesStatus', details: `Queried dues status for year ${year} paid=${isPaid}`, targetUser: null }).catch(() => {});
  res.json({ success: true, count: users.length, year, duesPaidStatus: isPaid, users });
});

const getUserById = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).select('-password -refreshToken');
  if (!user) { res.status(404); throw new Error('User not found'); }
  // Log get user by id
  res.json({ success: true, user });
});
/* ================================================================
   CLEAR SUPER ADMIN QUEUES
================================================================ */
const clearSuperAdminQueues = asyncHandler(async (req, res) => {
  const superAdmin = await Admin.findById(SUPER_ADMIN_ID);
  if (!superAdmin) { 
    res.status(404); 
    throw new Error('Super Admin not found'); 
  }

  

  superAdmin.pendingApprovals = [];
  superAdmin.paymentApprovals = [];
  
  await superAdmin.save();

  // Log clearing of super admin queues

  res.json({ 
    success: true, 
    message: 'All pending approvals and payment approvals cleared successfully',
    counts: { pendingApprovals: 0, paymentApprovals: 0 }
  });
});


// Controllers/bulkMigrateMembers.js
//
// TEMPORARY MIGRATION FUNCTION
// ─────────────────────────────────────────────────────────────────────────────
// Purpose: Migrate users currently sitting as 'prospect' in pendingApprovals
//          directly to full 'member' status with all dues paid from 2022-2026.
//
// This replaces the normal approvePaymentCurrentYear flow TEMPORARILY.
// Key differences from the normal flow:
//   1. Looks for role === 'prospect' (not 'prospectiveMember')
//   2. Checks pendingApprovals (not paymentApprovals) on the super admin doc
//   3. Registration fee is ₦10,000 (not ₦20,000)
//   4. Sets ALL dues 2022–2026 as paid in one shot
//      - 2022: ₦20,000
//      - 2023: ₦20,000
//      - 2024: ₦40,000
//      - 2025: ₦40,000
//      - 2026: ₦40,000
//   5. Sets isVerified = true
//   6. Role moves from 'prospect' → 'member'
//
// Route to add to adminRoutes.js:
//   const { bulkMigrateSingleMember, bulkMigrateAll } = require('../Controllers/bulkMigrateMembers');
//   router.put('/migrate-member', bulkMigrateSingleMember);   // one at a time
//   router.put('/migrate-all', bulkMigrateAll);               // all pending prospects at once
// ─────────────────────────────────────────────────────────────────────────────


// Dues schedule for migration
const MIGRATION_DUES = [
  { year: '2022', amount: 20000, dueDate: new Date('2023-01-31') },
  { year: '2023', amount: 20000, dueDate: new Date('2024-01-31') },
  { year: '2024', amount: 40000, dueDate: new Date('2025-01-31') },
  { year: '2025', amount: 40000, dueDate: new Date('2026-01-31') },
  { year: '2026', amount: 40000, dueDate: new Date('2027-01-31') },
];

const REGISTRATION_AMOUNT = 10000;

// Apply the migration to a single user document in place
const applyMigration = (user) => {
  // Set all dues 2022-2026 as paid
  MIGRATION_DUES.forEach(({ year, amount, dueDate }) => {
    user.dues.set(year, { payment: true, amount, dueDate });
  });
  user.markModified('dues');

  // Registration fee
  user.registration = {
    payment: true,
    amount: REGISTRATION_AMOUNT,
    dueDate: new Date(),
  };

  // Promote role and verify
  user.role       = 'member';
  user.isVerified = true;
  user.paymentToken = '';
  user.paymentReceipt = undefined;   // pending receipt handled — clear it with the token
  user.paymentAmount = undefined;    // ...and the pending amount
  user.signupApproved    = true;
  user.signupDisapproved = false;
};

/* ─────────────────────────────────────────────────────────────────────────────
   ROUTE 1: Migrate a SINGLE member by userId
   PUT /mobilcreateadmin/migrate-member
   Body: { userId }
────────────────────────────────────────────────────────────────────────────── */
const bulkMigrateSingleMember = asyncHandler(async (req, res) => {
  const { userId } = req.body;
  if (!userId) {
    res.status(400);
    throw new Error('userId is required');
  }

  const user = await User.findById(userId);
  if (!user) {
    res.status(404);
    throw new Error('User not found');
  }

  // Only migrate prospects — not already-active members
  if (user.role !== 'prospect') {
    return res.status(400).json({
      message: `User role is '${user.role}' — only 'prospect' users can be migrated with this function`,
    });
  }

  applyMigration(user);
  await user.save();

  // Remove from pendingApprovals on super admin
  const superAdmin = await Admin.findById(SUPER_ADMIN_ID);
  if (superAdmin) {
    superAdmin.pendingApprovals = superAdmin.pendingApprovals.filter(
      (a) => a.userId.toString() !== userId.toString()
    );
    await superAdmin.save();
  }

  // Send welcome email (non-blocking)
  try {
    await resend.emails.send({
      from: 'EMRAN Admin <noreply@emran.center>',
      to:  [user.email],
      cc:  ['emranannuitants@gmail.com'],
      subject: 'Welcome to EMRAN — Membership Confirmed',
      html: `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
          <div style="background:#001F5B;padding:30px;text-align:center;">
            <h1 style="color:#fff;margin:0;">Welcome to EMRAN!</h1>
          </div>
          <div style="padding:30px;background:#f9f9f9;">
            <p>Dear <strong>${user.fullname}</strong>,</p>
            <p>Your EMRAN membership has been confirmed and your account is now fully active.</p>
            <p>Your dues records have been updated for 2022 through 2026.</p>
            <p>Please log in at <a href="https://emran.center">emran.center</a> to access your dashboard.</p>
            <br/>
            <p>Warm regards,<br/><strong>EMRAN Secretariat</strong></p>
          </div>
        </div>
      `,
    });
  } catch (emailErr) {
    console.error('[Migration] Email error for', user.email, emailErr.message);
  }

  // Log migration of single member
  logAdminActivityEntry({ req, title: 'bulkMigrateSingleMember', details: `Migrated user ${userId} to member`, targetUser: userId, targetUserName: user.fullname }).catch(() => {});

  res.json({
    success: true,
    message: `${user.fullname} successfully migrated to full member`,
    user: {
      id:    user._id,
      name:  user.fullname,
      email: user.email,
      role:  user.role,
      dues:  Object.fromEntries(user.dues),
    },
  });
});

/* ─────────────────────────────────────────────────────────────────────────────
   ROUTE 2: Migrate ALL current prospects in pendingApprovals at once
   PUT /mobilcreateadmin/migrate-all
   Body: {} (no body needed — migrates everyone in pendingApprovals)
   
   Returns a summary: how many succeeded, how many failed, and who.
────────────────────────────────────────────────────────────────────────────── */
const bulkMigrateAll = asyncHandler(async (req, res) => {
  const superAdmin = await Admin.findById(SUPER_ADMIN_ID);
  if (!superAdmin) {
    res.status(404);
    throw new Error('Super admin not found');
  }

  const pending = superAdmin.pendingApprovals || [];
  if (!pending.length) {
    return res.json({ success: true, message: 'No pending approvals to migrate', migrated: 0 });
  }

  const results  = { success: [], failed: [], skipped: [] };
  const migratedIds = [];

  for (const entry of pending) {
    const userId = entry.userId?.toString();
    if (!userId) { results.failed.push({ userId: 'unknown', reason: 'Missing userId in pendingApprovals entry' }); continue; }

    try {
      const user = await User.findById(userId);
      if (!user) { results.failed.push({ userId, reason: 'User not found' }); continue; }

      // Skip anyone already beyond prospect
      if (user.role !== 'prospect') {
        results.skipped.push({ userId, name: user.fullname, role: user.role });
        continue;
      }

      applyMigration(user);
      await user.save();
      migratedIds.push(userId);

      // Send welcome email (non-blocking per user)
      resend.emails.send({
        from: 'EMRAN Admin <noreply@emran.center>',
        to:  [user.email],
        cc:  ['emranannuitants@gmail.com'],
        subject: 'Welcome to EMRAN — Membership Confirmed',
        html: `
          <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
            <div style="background:#001F5B;padding:30px;text-align:center;">
              <h1 style="color:#fff;margin:0;">Welcome to EMRAN!</h1>
            </div>
            <div style="padding:30px;background:#f9f9f9;">
              <p>Dear <strong>${user.fullname}</strong>,</p>
              <p>Your EMRAN membership has been confirmed and your account is now fully active.</p>
              <p>Your dues records have been updated for 2022 through 2026.</p>
              <p>Please log in at <a href="https://emran.center">emran.center</a> to access your dashboard.</p>
              <br/>
              <p>Warm regards,<br/><strong>EMRAN Secretariat</strong></p>
            </div>
          </div>
        `,
      }).catch(err => console.error('[Migration] Email error for', user.email, err.message));

      results.success.push({ userId, name: user.fullname, email: user.email });
    } catch (err) {
      results.failed.push({ userId, reason: err.message });
    }
  }

  // Remove all successfully migrated users from pendingApprovals
  if (migratedIds.length) {
    superAdmin.pendingApprovals = superAdmin.pendingApprovals.filter(
      (a) => !migratedIds.includes(a.userId?.toString())
    );
    await superAdmin.save();
  }

  // Log bulk migration summary
  logAdminActivityEntry({ req, title: 'bulkMigrateAll', details: `Bulk migration complete: migrated=${results.success.length}, skipped=${results.skipped.length}, failed=${results.failed.length}`, targetUser: null }).catch(() => {});

  res.json({
    success: true,
    message: `Migration complete`,
    migrated:  results.success.length,
    skipped:   results.skipped.length,
    failed:    results.failed.length,
    details:   results,
  });
});






/* ================================================================
   BIRTHDAY CHECK
   Checks all users' dateOfBirth and sends:
     1. A CSS-styled "Happy Birthday" email to users whose birthday is TODAY
        (signed by the President, Adebiyi Aderinto), using the birthday image.
     2. A CSS-styled reminder email to the admin (emranwebmgt@gmail.com)
        for users whose birthday is TOMORROW, using the reminder image.
================================================================ */
const BIRTHDAY_IMAGE_PATH  = "https://res.cloudinary.com/dtthdh8tb/image/upload/v1786695328/images_1.jfif_pacdxo.jpg";
const REMINDER_IMAGE_PATH  = "https://res.cloudinary.com/dtthdh8tb/image/upload/v1786695328/images.jfif_pcsqby.jpg";
const ADMIN_EMAIL          = 'emranwebmgt@gmail.com';

// Convert an image file to a base64 data-URI so it renders inline in email clients.
function toDataUri(filePath) {
  try {
    const lower = filePath.toLowerCase();
    const ext = lower.endsWith('.png') ? 'image/png'
              : lower.endsWith('.jpg') || lower.endsWith('.jpeg') ? 'image/jpeg'
              : lower.endsWith('.gif') ? 'image/gif'
              : 'image/jpeg';
    const base64 = fs.readFileSync(filePath).toString('base64');
    return `data:${ext};base64,${base64}`;
  } catch (err) {
    console.error('Failed to read image:', filePath, err.message || err);
    return '';
  }
}

// Returns { month, day } for comparison (UTC)
function md(date) {
  if (!date) return null;
  const d = new Date(date);
  if (isNaN(d.getTime())) return null;
  return { month: d.getUTCMonth(), day: d.getUTCDate() };
}

// CSS-styled Happy Birthday email for the user
// NOTE: assumes this lives in the same file/module as birthdayReminderEmail.js,
// so it can reuse getMilestoneBenefit() directly. If it's in a separate file, add:
//   const { getMilestoneBenefit } = require('./birthdayReminderEmail');

const happyBirthdayEmail = (user, today, imageUri) => {
  // NEW: age turning today + any milestone benefit, same logic as the admin reminder
  // ASSUMPTION: user.dateOfBirth holds the member's date of birth.
  const age = user.dateOfBirth
    ? today.getFullYear() - new Date(user.dateOfBirth).getFullYear()
    : null;
  const benefit = age !== null ? getMilestoneBenefit(age) : 'No benefits';
  const qualifiesForBenefit = benefit !== 'No benefits';
  const receivesCertificate = age === CERTIFICATE_AGE;

  return `
  <!DOCTYPE html>
  <html>
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
  <body style="margin:0;padding:0;background-color:#fdf2f4;font-family:'Segoe UI',Arial,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#fdf2f4;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 8px 30px rgba(0,0,0,0.12);">
            <tr>
              <td align="center" style="background:linear-gradient(135deg,#ff6b81,#ff416c);padding:34px 24px 20px;">
                <h1 style="margin:0;color:#ffffff;font-size:34px;letter-spacing:1px;">🎂 HAPPY BIRTHDAY 🎉</h1>
                <p style="margin:10px 0 0;color:rgba(255,255,255,0.9);font-size:16px;">${MdName(today)}</p>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:28px 36px 8px;">
                ${imageUri ? `<img src="${imageUri}" alt="Birthday" style="width:100%;max-width:420px;height:auto;border-radius:12px;display:block;margin:0 auto;" />` : ''}
              </td>
            </tr>
            <tr>
              <td style="padding:22px 36px 10px;text-align:center;">
                <p style="margin:0;color:#333;font-size:20px;">Dear <strong style="color:#ff416c;">${user.fullname}</strong>,</p>
                <p style="margin:14px 0 0;color:#555;font-size:16px;line-height:1.7;">
                  On behalf of the Executive Committee and the entire EMRAN family, we are delighted to
                  celebrate <strong>you</strong> today. May your special day be filled with joy, laughter,
                  good health, and the warmest wishes from all of us.
                </p>
                <p style="margin:14px 0 0;color:#555;font-size:16px;line-height:1.7;">
                  Thank you for being a valued member of our great association. We wish you a most wonderful
                  year ahead, blessed with peace, prosperity, and happiness.
                </p>
                ${qualifiesForBenefit ? `
                <div style="margin:18px 0 0;background:#fff5f6;border:1px solid #ffd1d8;border-radius:10px;padding:16px 20px;text-align:left;">
                  <p style="margin:0;color:#ff416c;font-size:15px;font-weight:bold;">🎁 You've reached a milestone birthday!</p>
                  <p style="margin:8px 0 0;color:#555;font-size:15px;line-height:1.7;">
                    Turning ${age} qualifies you for EMRAN's milestone birthday gift of <strong>${benefit}</strong>.
                    Kindly reach out to the Executive Committee (EXCO) with your Full name and Payment details at
                    <a href="mailto:emranannuitants@gmail.com" style="color:#ff416c;">emranannuitants@gmail.com</a>
                    to apply for your benefit.
                  </p>
                  ${receivesCertificate ? `<p style="margin:10px 0 0;color:#555;font-size:15px;line-height:1.7;">
                    📎 Your <strong>Certificate of Milestone Age Celebration</strong> is attached to this email as a PDF.
                  </p>` : ''}
                </div>` : ''}
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:18px 36px 26px;">
                <div style="border-top:2px dashed #ffd1d8;width:70%;margin:0 auto;"></div>
                <p style="margin:22px 0 0;color:#333;font-size:15px;">Warm Birthday Greetings,</p>
                <p style="margin:6px 0 0;color:#ff416c;font-size:18px;font-weight:bold;">${president}</p>
                <p style="margin:2px 0 0;color:#888;font-size:13px;">President, ExxonMobil Retirees Association of Nigeria (EMRAN)</p>
              </td>
            </tr>
            <tr>
              <td align="center" style="background:#f7f7f7;padding:16px;">
                <p style="margin:0;color:#aaa;font-size:12px;">© ${new Date().getFullYear()} EMRAN — Advancing Retirees' Welfare</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
  </html>`;
};

// CSS-styled reminder email sent to the admin (emranwebmgt@gmail.com)
// Milestone birthday gift amounts — from EMRAN welfare policy
// NEW: drives the "benefit" shown in the reminder email
const MILESTONE_BENEFITS = {
  70: '₦50,000',
  80: '₦60,000',
  90: '₦80,000',
  100: '₦100,000',
};

// NEW: returns the fixed gift amount for a milestone age, or 'No benefits' otherwise
const getMilestoneBenefit = (age) => MILESTONE_BENEFITS[age] || 'No benefits';

const birthdayReminderEmail = (user, tomorrow, imageUri) => {
  // NEW: age the member turns tomorrow, and their milestone benefit (if any)
  // ASSUMPTION: user.dateOfBirth holds the member's date of birth.
  // If your User model uses a different field name (e.g. user.dob), change this one line.
  const age = user.dateOfBirth
    ? tomorrow.getFullYear() - new Date(user.dateOfBirth).getFullYear()
    : null;
  const benefit = age !== null ? getMilestoneBenefit(age) : 'No benefits';

  return `
  <!DOCTYPE html>
  <html>
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
  <body style="margin:0;padding:0;background-color:#eef4ff;font-family:'Segoe UI',Arial,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#eef4ff;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 8px 30px rgba(0,0,0,0.12);">
            <tr>
              <td align="center" style="background:linear-gradient(135deg,#2d6cdf,#1a4fc4);padding:30px 24px 18px;">
                <h1 style="margin:0;color:#ffffff;font-size:26px;letter-spacing:0.5px;">📅 Birthday Reminder</h1>
                <p style="margin:8px 0 0;color:rgba(255,255,255,0.9);font-size:15px;">Upcoming birthdays — ${MdName(tomorrow)}</p>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:24px 36px 8px;">
                ${imageUri ? `<img src="${imageUri}" alt="Birthday Reminder" style="width:100%;max-width:420px;height:auto;border-radius:12px;display:block;margin:0 auto;" />` : ''}
              </td>
            </tr>
            <tr>
              <td style="padding:22px 36px 12px;text-align:left;">
                <p style="margin:0;color:#333;font-size:16px;">Dear <strong>EMRAN Admin</strong>,</p>
                <p style="margin:14px 0 0;color:#555;font-size:15px;line-height:1.7;">
                  This is a gentle reminder that the following member(s) will be celebrating their birthday
                  <strong style="color:#1a4fc4;">tomorrow</strong>. We kindly request that you prepare and
                  post a warm birthday message for them.
                </p>
                <div style="margin:16px 0 0;background:#f4f7ff;border:1px solid #dbe4ff;border-radius:10px;padding:16px 20px;">
                  <p style="margin:0;color:#1a4fc4;font-size:15px;font-weight:bold;">Member(s) with birthday tomorrow:</p>
                  <ul style="margin:10px 0 0;padding-left:20px;color:#444;font-size:15px;line-height:1.8;">
                    <li><strong>${user.fullname}</strong> — ${user.email || 'No email on file'}</li>
                    <li>Age turning: <strong>${age !== null ? age : 'Unknown'}</strong></li>
                    <li>Milestone benefit: <strong style="color:${benefit === 'No benefits' ? '#999999' : '#1a4fc4'};">${benefit}</strong></li>
                  </ul>
                </div>
                <p style="margin:16px 0 0;color:#555;font-size:15px;line-height:1.7;">
                  Please ensure a birthday message is sent to celebrate them. Thank you for your attention.
                </p>
                ${benefit !== 'No benefits' ? `
                <p style="margin:12px 0 0;color:#999999;font-size:12px;line-height:1.6;">
                  Benefit shown is based on age only — please confirm the member has met all financial obligations and has no outstanding rule violations before disbursing.
                </p>` : ''}
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:18px 36px 26px;">
                <div style="border-top:2px dashed #c8d8ff;width:70%;margin:0 auto;"></div>
                <p style="margin:22px 0 0;color:#333;font-size:15px;">Warm regards,</p>
                <p style="margin:6px 0 0;color:#1a4fc4;font-size:18px;font-weight:bold;">${president}</p>
                <p style="margin:2px 0 0;color:#888;font-size:13px;">President, ExxonMobil Retirees Association of Nigeria (EMRAN)</p>
              </td>
            </tr>
            <tr>
              <td align="center" style="background:#f7f7f7;padding:16px;">
                <p style="margin:0;color:#aaa;font-size:12px;">© ${new Date().getFullYear()} EMRAN — Advancing Retirees' Welfare</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
  </html>`;
};


      

// Helper to format a Date as "7th August, 2026"
function MdName(d) {
  if (!d) return '';
  const date = new Date(d);
  const day = date.getUTCDate();
  const month = date.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });
  const year = date.getUTCFullYear();
  const suffix = (day % 10 === 1 && day % 100 !== 11) ? 'st'
               : (day % 10 === 2 && day % 100 !== 12) ? 'nd'
               : (day % 10 === 3 && day % 100 !== 13) ? 'rd' : 'th';
  return `${day}${suffix} ${month}, ${year}`;
}
// Main controller: find today's & tomorrow's birthdays, send the emails.

// Controllers/fortuneAdminCtrl.js — checkBirthdays function
// Replace your existing checkBirthdays function with this one.
// Changes:
// 1. Milestone birthdays (70,80,90,100) CC annuitants email
// 2. Regular birthdays go to member only — no CC
// 3. Tomorrow reminder digest CCs annuitants + fxudegbu@gmail.com
// Controllers/fortuneAdminCtrl.js
// DROP-IN REPLACEMENT for the existing checkBirthdays function only.
// Everything else in the file (happyBirthdayEmail, birthdayReminderEmail,
// getMilestoneBenefit, MILESTONE_BENEFITS, BIRTHDAY_IMAGE_PATH,
// REMINDER_IMAGE_PATH, ADMIN_EMAIL, MdName) stays exactly as-is — this just
// wires checkBirthdays back to those existing builders instead of the
// plain inline HTML that replaced them.
//
// What changed vs. the version you flagged:
// 1. Today's birthday email now renders via happyBirthdayEmail(member, today,
//    BIRTHDAY_IMAGE_PATH) — image, milestone gift box, and President sign-off
//    all restored.
// 2. Milestone-only CC logic kept (regular birthdays → member only, no CC;
//    milestone birthdays 70/80/90/100 → CC added), but the CC address is
//    fixed to emranannuitants@gmail.com (was pointing at
//    louisjoseph131@gmail.com).
// 3. Tomorrow's reminder now renders via birthdayReminderEmail(member,
//    tomorrow, REMINDER_IMAGE_PATH) — one styled reminder email per member
//    with a birthday tomorrow, same image/box/sign-off as your screenshots.
//    CC stays emranannuitants@gmail.com + fxudegbu@gmail.com either way,
//    since that's an internal admin heads-up, not member-facing.

const checkBirthdays = async (req, res) => {
  try {
    const today    = new Date();
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const todayDay   = today.getDate();
    const todayMonth = today.getMonth() + 1;
    const tomDay     = tomorrow.getDate();
    const tomMonth   = tomorrow.getMonth() + 1;

    // Fetch all active members with a dateOfBirth
    const members = await User.find({
      dateOfBirth: { $exists: true, $ne: null },
      role: 'member',
    }).select('fullname email phone dateOfBirth image');

    const MILESTONE_AGES = [70, 80, 90, 100];

    // ── TODAY'S BIRTHDAYS ────────────────────────────────────────────────────
    const todayBirthdays = members.filter(m => {
      const dob = new Date(m.dateOfBirth);
      return dob.getDate() === todayDay && (dob.getMonth() + 1) === todayMonth;
    });

    for (const member of todayBirthdays) {
      const dob         = new Date(member.dateOfBirth);
      const age         = today.getFullYear() - dob.getFullYear();
      const isMilestone = MILESTONE_AGES.includes(age);

      const emailPayload = {
        from:    'EMRAN Secretariat <noreply@emran.center>',
        to:      [member.email],
        subject: `Happy Birthday ${member.fullname}! 🎂 — From EMRAN`,
        html:    happyBirthdayEmail(member, today, BIRTHDAY_IMAGE_PATH),
      };

      // Only CC annuitants for milestone birthdays (70/80/90/100)
      if (isMilestone) {
        emailPayload.cc = ['emranannuitants@gmail.com', 'fxudegbu@gmail.com', 'nellievision@gmail.com', 'boathekame@gmail.com'];

        // Attach the milestone certificate ONLY for the 80th birthday (member photo, or the EMRAN logo when there is none).
        // If generation fails the birthday email still goes out without it.
        if (age === CERTIFICATE_AGE) try {
          const certBuf = await generateMilestoneCertificate({
            fullname:     member.fullname,
            age,
            birthdayDate: new Date(today.getFullYear(), dob.getUTCMonth(), dob.getUTCDate()),
            imageUrl:     member.image,
          });
          emailPayload.attachments = [{
            filename:    `EMRAN_Milestone_Certificate_${String(member.fullname).trim().replace(/[^A-Za-z0-9]+/g, '_')}.pdf`,
            content:     certBuf.toString('base64'),
            contentType: 'application/pdf',
          }];
        } catch (certErr) {
          console.error(`[Birthday] Certificate failed for ${member.fullname}:`, certErr.message);
        }
      }

      await resend.emails.send(emailPayload);
      console.log(`[Birthday] Sent to ${member.fullname} (${member.email}) — age ${age}${isMilestone ? ' MILESTONE' : ''}`);
    }

    // ── TOMORROW'S BIRTHDAYS — admin reminder ────────────────────────────────
 const tomorrowBirthdays = members.filter(m => {
  const dob = new Date(m.dateOfBirth);
  return dob.getDate() === tomDay && (dob.getMonth() + 1) === tomMonth;
});

for (const member of tomorrowBirthdays) {
  const dob         = new Date(member.dateOfBirth);
  const age         = tomorrow.getFullYear() - dob.getFullYear();
  const isMilestone = MILESTONE_AGES.includes(age);

  // CC annuitants ONLY when the tomorrow reminder is for a milestone age
  const cc = isMilestone
    ? ['fxudegbu@gmail.com', 'nellievision@gmail.com', 'emranannuitants@gmail.com', 'boathekame@gmail.com', ] 
    : ['fxudegbu@gmail.com', 'nellievision@gmail.com', 'boathekame@gmail.com', ];

  await resend.emails.send({
    from:    'EMRAN Portal <noreply@emran.center>',
    to:      ['emranwebmgt@gmail.com'],
    cc,
    subject: `EMRAN: Birthday Tomorrow${isMilestone ? ` (MILESTONE - Age ${age})` : ''} — ${member.fullname}`,
    html:    birthdayReminderEmail(member, tomorrow, REMINDER_IMAGE_PATH),
  });
  console.log(`[Birthday] Tomorrow reminder sent for ${member.fullname} (age ${age})${isMilestone ? ' — MILESTONE, CC annuitants' : ''}`);
}

    

    res.status(200).json({
      success: true,
      message: `Birthday check complete. Today: ${todayBirthdays.length}, Tomorrow: ${tomorrowBirthdays.length}`,
      todayCount:    todayBirthdays.length,
      tomorrowCount: tomorrowBirthdays.length,
    });

  } catch (err) {
    console.error('[Birthday] checkBirthdays error:', err.message);
    res.status(500).json({ success: false, message: err.message });
  }
};




        

// ── checkBirthdays ends here — everything above is unchanged from before ──


// ══════════════════════════════════════════════════════════════════════════
//  listBirthdays — now correctly declared OUTSIDE checkBirthdays, at the
//  top level of the file, so it's actually visible to module.exports below.
//  Read-only, no emails sent — safe for the admin dashboard page to call on
//  every load/refresh.
// ══════════════════════════════════════════════════════════════════════════
const listBirthdays = asyncHandler(async (req, res) => {
  const users = await User.find({ dateOfBirth: { $exists: true, $ne: null }, role: { $ne: 'deceased' } })
    .select('fullname email dateOfBirth role')
    .lean();

  // "Today" is the association's home date (Africa/Lagos); birthdays are UTC calendar days.
  const [todayY, todayMo, todayDay] = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' }).split('-').map(Number);
  const todayMD = { m: todayMo - 1, d: todayDay };

  const withNextBirthday = users.map(u => {
    const dob = new Date(u.dateOfBirth);
    let next = new Date(Date.UTC(todayY, dob.getUTCMonth(), dob.getUTCDate()));
    const nextMD = { m: next.getUTCMonth(), d: next.getUTCDate() };
    const alreadyPassed = nextMD.m < todayMD.m || (nextMD.m === todayMD.m && nextMD.d < todayMD.d);
    if (alreadyPassed) {
      next = new Date(Date.UTC(todayY + 1, dob.getUTCMonth(), dob.getUTCDate()));
    }
    const isToday = nextMD.m === todayMD.m && nextMD.d === todayMD.d;
    return { ...u, nextBirthday: next, isToday };
  }).sort((a, b) => a.nextBirthday - b.nextBirthday);

  res.json({
    success: true,
    count: withNextBirthday.length,
    totalUsersChecked: await User.countDocuments({}),
    birthdays: withNextBirthday,
  });
});


/* ── DATA QUERY ───────────────────────────────────────────────────────────
   GET /mobilcreateadmin/dataquery
   Filters (all optional, combined with AND):
     status        member | prospectiveMember | prospect | deceased | admin     (user.role)
     dues          paid | unpaid            + duesYear (default: current year; no record counts as unpaid)
     registration  paid | unpaid
     dob           set | missing
     birthMonth    1-12
     ageMin, ageMax                          (whole years, from dateOfBirth)
     retirementYear  e.g. 2015
     company       MPN | EEPNL
     location      Lagos | QIT/Eket | Port Harcourt/Onne | Bonny | USA | Europe | Asia
     approved      yes | no                 (signupApproved)
     verified      yes | no                 (isVerified)
     method        email | google          (registrationMethod)
     hasPhoto      yes | no
     debt          owing                   (debt > 0)
     spouse        yes | no                (spouse recorded / "None" or blank)
     nextOfKin     yes | no                (next of kin name recorded or not)
     beneficiary   yes | no                (beneficiary name recorded or not)
     beneficiaryDetails  complete | incomplete   (beneficiary name + email + phone all filled in, or not)
     q             name / email / phone / staff id / pension id text search
     sort          name | dob | age | retirement | joined | lastLogin   order = asc | desc
     limit         default 2000, max 5000
   Returns the matching members plus `summary` = head-count per status for the whole database.
──────────────────────────────────────────────────────────────────────────── */
const dataQuery = asyncHandler(async (req, res) => {
  const {
    status, dues, duesYear, registration, dob, birthMonth, ageMin, ageMax, retirementYear,
    company, location, approved, verified, method, hasPhoto, debt, q,
    spouse, nextOfKin, beneficiary, beneficiaryDetails,
    sort = 'name', order = 'asc',
  } = req.query;
  const limit = Math.min(Math.max(Number(req.query.limit) || 2000, 1), 5000);

  const and = [];
  const esc = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  if (status && status !== 'all') and.push({ role: status });

  if (dues === 'paid' || dues === 'unpaid') {
    const y = String(Number(duesYear) || new Date().getFullYear());
    and.push(dues === 'paid' ? { [`dues.${y}.payment`]: true } : { [`dues.${y}.payment`]: { $ne: true } });
  }
  if (registration === 'paid')   and.push({ 'registration.payment': true });
  if (registration === 'unpaid') and.push({ 'registration.payment': { $ne: true } });

  if (dob === 'set')     and.push({ dateOfBirth: { $exists: true, $ne: null } });
  if (dob === 'missing') and.push({ $or: [{ dateOfBirth: { $exists: false } }, { dateOfBirth: null }] });

  if (birthMonth) and.push({ $expr: { $eq: [{ $month: '$dateOfBirth' }, Number(birthMonth)] } });

  const now = new Date();
  if (ageMin !== undefined && ageMin !== '') {   // at least N years old  -> born on/before today-N years
    and.push({ dateOfBirth: { $lte: new Date(Date.UTC(now.getUTCFullYear() - Number(ageMin), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59)) } });
  }
  if (ageMax !== undefined && ageMax !== '') {   // at most N years old   -> born after today-(N+1) years
    and.push({ dateOfBirth: { $gt: new Date(Date.UTC(now.getUTCFullYear() - Number(ageMax) - 1, now.getUTCMonth(), now.getUTCDate(), 23, 59, 59)) } });
  }

  if (retirementYear) {
    const y = Number(retirementYear);
    and.push({ $or: [
      { retirementYear: y },
      { dateOfRetirement: { $gte: new Date(Date.UTC(y, 0, 1)), $lt: new Date(Date.UTC(y + 1, 0, 1)) } },
    ] });
  }

  if (company)  and.push({ companyAtRetirement: company });
  if (location) and.push({ locationOfRetirement: location });
  if (approved === 'yes') and.push({ signupApproved: true });
  if (approved === 'no')  and.push({ signupApproved: { $ne: true } });
  if (verified === 'yes') and.push({ isVerified: true });
  if (verified === 'no')  and.push({ isVerified: { $ne: true } });
  if (method) and.push({ registrationMethod: method });
  if (hasPhoto === 'yes') and.push({ 'image.0': { $exists: true } });
  if (hasPhoto === 'no')  and.push({ 'image.0': { $exists: false } });
  if (debt === 'owing')   and.push({ debt: { $gt: 0 } });

  // Spouse / next of kin / beneficiary: "recorded" = has real text (not blank, not a "None" placeholder)
  const PLACEHOLDER = /^\s*(none|nil|n\/a|na|no)\s*$/i;
  const recorded = (field) => ({ $and: [{ [field]: { $regex: '\\S' } }, { [field]: { $not: PLACEHOLDER } }] });
  const notRecorded = (field) => ({ $or: [{ [field]: { $not: /\S/ } }, { [field]: PLACEHOLDER }] });
  const kinFilter = (val, field) => {
    if (val === 'yes') and.push(recorded(field));
    if (val === 'no')  and.push(notRecorded(field));
  };
  kinFilter(spouse, 'spouse');
  kinFilter(nextOfKin, 'nextOfKin');
  kinFilter(beneficiary, 'beneficiary');
  if (beneficiaryDetails === 'complete') {
    and.push(recorded('beneficiary'), { beneficiaryEmail: { $regex: '\\S' } }, { beneficiaryPhone: { $regex: '\\S' } });
  }
  if (beneficiaryDetails === 'incomplete') {
    and.push({ $or: [notRecorded('beneficiary'), { beneficiaryEmail: { $not: /\S/ } }, { beneficiaryPhone: { $not: /\S/ } }] });
  }

  if (q && String(q).trim()) {
    const rx = { $regex: esc(String(q).trim()), $options: 'i' };
    and.push({ $or: [{ fullname: rx }, { email: rx }, { phone: rx }, { staffId: rx }, { pensionId: rx },
      { spouse: rx }, { nextOfKin: rx }, { nextOfKinPhone: rx }, { nextOfKinEmail: rx },
      { beneficiary: rx }, { beneficiaryPhone: rx }, { beneficiaryEmail: rx }] });
  }

  const sortMap = {
    name: { fullname: 1 }, dob: { dateOfBirth: 1 }, age: { dateOfBirth: 1 },
    retirement: { dateOfRetirement: 1, retirementYear: 1 }, joined: { createdAt: 1 }, lastLogin: { lastLogin: 1 },
  };
  const sortSpec = { ...(sortMap[sort] || sortMap.name) };
  const dir = order === 'desc' ? -1 : 1;
  Object.keys(sortSpec).forEach(k => { sortSpec[k] = sort === 'age' ? -dir : dir; }); // older first when sorting age asc

  const filter = and.length ? { $and: and } : {};

  const [users, total, summaryAgg] = await Promise.all([
    User.find(filter)
      .select('fullname email phone role dateOfBirth dateOfRetirement retirementYear companyAtRetirement locationOfRetirement departmentOfRetirement registration dues debt signupApproved isVerified registrationMethod staffId pensionId address spouse spousePhone nextOfKin nextOfKinEmail nextOfKinPhone beneficiary beneficiaryEmail beneficiaryPhone createdAt lastLogin image')
      .sort(sortSpec)
      .limit(limit)
      .lean(),
    User.countDocuments(filter),
    User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
  ]);

  const duesY = String(Number(duesYear) || now.getFullYear());
  const rows = users.map(u => {
    const d = u.dues && (u.dues[duesY] || (u.dues.get && u.dues.get(duesY)));
    const born = u.dateOfBirth ? new Date(u.dateOfBirth) : null;
    let age = null;
    if (born) {
      age = now.getUTCFullYear() - born.getUTCFullYear();
      const hadBirthday = now.getUTCMonth() > born.getUTCMonth() ||
        (now.getUTCMonth() === born.getUTCMonth() && now.getUTCDate() >= born.getUTCDate());
      if (!hadBirthday) age -= 1;
    }
    const first = Array.isArray(u.image) ? u.image[0] : u.image;
    return {
      _id: u._id, fullname: u.fullname, email: u.email, phone: u.phone, role: u.role,
      dateOfBirth: u.dateOfBirth || null, age,
      dateOfRetirement: u.dateOfRetirement || null,
      retirementYear: u.retirementYear || (u.dateOfRetirement ? new Date(u.dateOfRetirement).getUTCFullYear() : null),
      companyAtRetirement: u.companyAtRetirement || '', locationOfRetirement: u.locationOfRetirement || '',
      departmentOfRetirement: u.departmentOfRetirement || '',
      registrationPaid: !!(u.registration && u.registration.payment),
      duesYear: duesY, duesPaid: !!(d && d.payment), duesAmount: d ? d.amount || 0 : 0,
      debt: u.debt || 0,
      signupApproved: !!u.signupApproved, isVerified: !!u.isVerified, registrationMethod: u.registrationMethod || '',
      staffId: u.staffId || '', pensionId: u.pensionId || '', address: u.address || '',
      spouse: PLACEHOLDER.test(u.spouse || '') ? '' : (u.spouse || ''), spousePhone: u.spousePhone || '',
      nextOfKin: u.nextOfKin || '', nextOfKinEmail: u.nextOfKinEmail || '', nextOfKinPhone: u.nextOfKinPhone || '',
      beneficiary: u.beneficiary || '', beneficiaryEmail: u.beneficiaryEmail || '', beneficiaryPhone: u.beneficiaryPhone || '',
      hasPhoto: !!(first && (typeof first === 'string' ? first : first.url)),
      createdAt: u.createdAt, lastLogin: u.lastLogin || null,
    };
  });

  const summary = { total: 0 };
  summaryAgg.forEach(r => { summary[r._id || 'unknown'] = r.count; summary.total += r.count; });

  logAdminActivityEntry({ req, title: 'dataQuery', details: `Data query returned ${total} user(s) — filters: ${JSON.stringify(Object.fromEntries(Object.entries(req.query).filter(([k, v]) => v && !['adminId', 'adminName'].includes(k))))}`, targetUser: null }).catch(() => {});

  res.json({ success: true, count: rows.length, total, truncated: total > rows.length, duesYear: duesY, summary, users: rows });
});

/* ── GET USERS WITH DOB ONLY ──────────────────────────────────────────────── */

const getUsersDob = asyncHandler(async (req, res) => {
  const users = await User.find({}) // removed the filter
    .select('fullname email dateOfBirth') // only return these 3 fields
    .sort({ dateOfBirth: 1 }) // oldest first. Users with no DOB will show at the top
    .lean();

  res.json({ 
    success: true, 
    count: users.length, 
    users 
  });
});
/* ── MILESTONE MEMBERS FOR A YEAR ─────────────────────────────────────────
   GET /mobilcreateadmin/milestone-members            (defaults to current year)
   GET /mobilcreateadmin/milestone-members?year=2026
   Members who turn 70, 80, 90 or 100 at any point in the year (Jan 1 – Dec 31).
   Returns only fullname, email, phone.
──────────────────────────────────────────────────────────────────────────── */

const getMilestoneMembers = asyncHandler(async (req, res) => {
  const year = Number(req.query.year) || new Date().getFullYear();
  const MILESTONE_AGES = [70, 80, 90, 100];

  // Turning age A in `year` means born in (year - A), between Jan 1 and May 31
  const dobRanges = MILESTONE_AGES.map(age => {
    const birthYear = year - age;
    return {
      dateOfBirth: {
        $gte: new Date(Date.UTC(birthYear, 0, 1)),
        $lt:  new Date(Date.UTC(birthYear, 5, 1)),
      },
    };
  });

  const users = await User.find({ role: 'member', $or: dobRanges })
    .select('fullname email phone dateOfBirth -_id')
    .sort({ fullname: 1 })
    .lean();

  const members = users.map(u => ({
    fullname: u.fullname,
    email: u.email,
    phone: u.phone,
    dateOfBirth: u.dateOfBirth,
    age: year - new Date(u.dateOfBirth).getUTCFullYear(),
  }));

  res.json({ success: true, year, count: members.length, members });
});

/* ================================================================
   ONE-TIME CLEANUP — clear impossible dates of birth (younger than 45)
   POST /api/.../clear-underage-dob   (use the same base path as your other admin routes)
   body: { adminId: "<super admin id>", apply: false }
   - apply false/omitted = PREVIEW only: lists who would be cleared, saves nothing
   - apply true          = clears dateOfBirth (the date is removed, nothing else is touched)
   Only the date of birth is emptied; accounts are never deleted. 'deceased' placeholder
   records are skipped (they use a fixed placeholder date on purpose).
================================================================ */
const clearUnderageDob = asyncHandler(async (req, res) => {
  const { adminId, apply = false } = req.body;
  if (String(adminId) !== SUPER_ADMIN_ID) { res.status(403); throw new Error('Only the super admin can run this.'); }

  const cutoff = latestAllowedDob();
  const filter = { role: { $ne: 'deceased' }, dateOfBirth: { $exists: true, $ne: null, $gt: cutoff } };
  const affected = await User.find(filter).select('fullname email role dateOfBirth').sort({ fullname: 1 }).lean();

  const list = affected.map(u => ({
    id: u._id, fullname: u.fullname, email: u.email, role: u.role,
    dateOfBirth: u.dateOfBirth ? new Date(u.dateOfBirth).toISOString().split('T')[0] : null,
  }));

  if (apply !== true) {
    return res.json({
      success: true, applied: false, minAge: MIN_MEMBER_AGE,
      bornAfter: cutoff.toISOString().split('T')[0], count: list.length, members: list,
      message: `PREVIEW ONLY — ${list.length} member(s) would have their date of birth cleared. Send apply: true to do it.`,
    });
  }

  const result = await User.updateMany(filter, { $unset: { dateOfBirth: 1 } });
  logAdminActivityEntry({ req, title: 'clearUnderageDob', details: `Cleared date of birth for ${result.modifiedCount} member(s) younger than ${MIN_MEMBER_AGE}`, targetUser: null }).catch(() => {});

  res.json({
    success: true, applied: true, minAge: MIN_MEMBER_AGE, count: result.modifiedCount,
    members: list,   // keep this response — it is your record of who was cleared and their old dates
    message: `Cleared date of birth for ${result.modifiedCount} member(s).`,
  });
});

module.exports = {
  clearUnderageDob,
  createAdmin, loginAdmin, getAllAdmins, updateAdmin, deleteAdmin, getAdmin,
  approveSignup, disapproveSignup, resendPaymentEmail, resendWelcomeEmail, sendWelcomeEmail, sendPaymentConfirmation,
  approvePayment, approvePaymentCurrentYear, approvePaymentNextYear, disapprovePayment,
  deleteDuesYear, listBirthdays, dataQuery,
  sendSupportMessageToUser, getUsersDob, 
  updateUserProfile, deleteUserAccount, getAllUsers, findUsers, findUsersByDuesStatus, getUserById,
  clearSuperAdminQueues, bulkMigrateSingleMember, bulkMigrateAll, checkBirthdays, 
  getMilestoneMembers
};


// Add this function inside Controllers/fortuneAdminCtrl.js (near checkBirthdays),
// https://res.cloudinary.com/dtthdh8tb/image/upload/v1786695328/images_1.jfif_pacdxo.jpg
// https://res.cloudinary.com/dtthdh8tb/image/upload/v1786695328/images.jfif_pcsqby.jpg
