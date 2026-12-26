
const User = require('../Models/fortuneUsersModel');
const Admin = require('../Models/fortuneAdminModel');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const { parseDateOnly } = require('../Utils/dateOnly');
const { uploadReceipt } = require('../Utils/cloudinary');
const { isUnderMinAge, MIN_AGE_MESSAGE } = require('../Utils/ageRule');
const asyncHandler = require('express-async-handler');
const { Resend } = require('resend');
const nodemailer = require('nodemailer');
const { OAuth2Client } = require('google-auth-library');

const resend = new Resend(process.env.EMRAN_RESEND_API_KEY);
const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
const SUPER_ADMIN_ID = '6a3a408087e7a7380d79d4db';
// Copied on every signup request and every payment-confirmation attempt (besides emranwebmgt@gmail.com)
const NOTIFY_CC = [
  process.env.SECRETARY_EMAIL || 'fxudegbu@gmail.com',   // Fortunatus
  process.env.PRESIDENT_EMAIL || 'biyimail@gmail.com',   // President
];

const generateToken = (id) => jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: '7d' });

// ── SURNAME HELPER ──────────────────────────────────────────────────────────
// Takes the first real word of a full name (skipping titles like Engr., Chief, Dr.)
// Used to backfill `surname` for existing users and for Google signups.
const TITLE_WORDS = new Set(['mr','mrs','ms','miss','dr','prof','engr','eng','chief','barr','alhaji','alhaja','hon','rev','pastor','sir','dame','elder','mallam']);
const firstNameOf = (fullname) => {
  const parts = String(fullname || '').trim().split(/\s+/)
    .map(p => p.replace(/[^A-Za-z'-]/g, '')).filter(Boolean);
  return parts.find(p => !TITLE_WORDS.has(p.toLowerCase())) || parts[0] || 'Unknown';
};

/* ================================================================
   PAYMENT CONFIRMATION
================================================================ */
const paymentConfirmation = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { token, year } = req.body;
  const user = await User.findById(id);
  if (!user) { res.status(404); throw new Error('User not found'); }
  user.paymentToken = token;
  await user.save();
  const superAdmin = await Admin.findById(SUPER_ADMIN_ID);
  if (superAdmin) {
    superAdmin.paymentApprovals.push({ userId: user._id, fullname: user.fullname, email: user.email, phone: user.phone, paymentToken: user.paymentToken, year, requestedAt: new Date() });
    await superAdmin.save();
  }
  try {
    const { error } = await resend.emails.send({
      from: 'EMRAN Dues Payment Confirmation <noreply@emran.center>',
      to: ['emranwebmgt@gmail.com'],
      cc: NOTIFY_CC,
      subject: 'Dues Payment Confirmation Request',
      html: `<h2>Dues Payment Confirmation Request</h2><p>${user.fullname} has made payment and is awaiting approval:</p><ul><li><strong>Name:</strong> ${user.fullname}</li><li><strong>Email:</strong> ${user.email}</li><li><strong>Phone:</strong> ${user.phone}</li><li><strong>Payment Token:</strong> ${user.paymentToken}</li><li><strong>User ID:</strong> ${user._id}</li></ul><p>Please review in the admin portal.</p>`,
    });
    if (error) console.error('Resend error (paymentConfirmation):', error);
  } catch (err) { console.error('Email error:', err); }
  res.json({ message: 'Payment confirmation submitted successfully. Admin will verify shortly.' });
});

/* ================================================================
   PUBLIC DUES PAGE  (no login, no URL params)
   The Mobilretirees "Pay your dues" page is open to everyone, so these two endpoints are public:

   GET  /mobilcreateuser/searchmembers?name=Emeka
        Finds members by FIRST NAME (matches anywhere in the full name) and returns only what the
        page needs to let a person pick themselves: id, full name and a masked email hint.
        Phone numbers, dues history and everything else stay private.

   POST /mobilcreateuser/submitduesproof      (multipart/form-data)
        Fields: userId, token (optional 6 digits), receipt (optional image or PDF file).
        EITHER the receipt OR the 6-digit code is enough — both is fine too.
================================================================ */
const PAYER_ROLES = ['member', 'prospectiveMember'];
const OBJECT_ID_RE = /^[a-f\d]{24}$/i;
const TOKEN_RE = /^\d{6}$/;
const MAX_SEARCH_RESULTS = 30;
const MAX_PAID_AMOUNT = 100000000;   // ₦100 million — a sanity limit against typing mistakes

// "40,000" / "₦40000" / "40000.50" -> 40000 / 40000 / 40000.5 ; anything else (empty, text, zero, negative, huge) -> null
const parseAmount = (raw) => {
  const cleaned = String(raw ?? '').replace(/[,\s₦]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return n > 0 && n <= MAX_PAID_AMOUNT ? n : null;
};
const formatNaira = (n) => `\u20a6${Number(n).toLocaleString('en-NG')}`;

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const escapeHtml = (str) => String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// "emeka.okafor@gmail.com" -> "em***@gmail.com"  (just enough to tell two people with the same name apart)
const maskEmail = (email) => {
  const [local = '', domain = ''] = String(email || '').split('@');
  if (!domain) return '';
  return `${local.slice(0, Math.min(2, local.length))}***@${domain}`;
};

const searchMembersByName = asyncHandler(async (req, res) => {
  const first = String(req.query.name || '').trim().split(/\s+/)[0] || '';   // first name only — extra words are ignored
  if (first.length < 2) return res.status(400).json({ message: 'Please type your first name (at least 2 letters).' });
  if (first.length > 40) return res.status(400).json({ message: 'That name is too long. Please type just your first name.' });

  const found = await User.find({ fullname: { $regex: escapeRegex(first), $options: 'i' }, role: { $in: PAYER_ROLES } })
    .select('_id fullname email')
    .sort({ fullname: 1 })
    .limit(MAX_SEARCH_RESULTS + 1)
    .lean();

  const truncated = found.length > MAX_SEARCH_RESULTS;
  const users = found.slice(0, MAX_SEARCH_RESULTS).map(u => ({ _id: u._id, fullname: u.fullname, emailHint: maskEmail(u.email) }));
  res.json({ success: true, count: users.length, truncated, users });
});

const submitDuesProof = asyncHandler(async (req, res) => {
  const userId = String(req.body?.userId || '').trim();
  const token = String(req.body?.token || '').trim();
  const receipt = req.receipt || null;      // set by Middlewares/uploadReceipt.js when a valid image/PDF was sent

  if (!OBJECT_ID_RE.test(userId)) return res.status(400).json({ message: 'Please search for your name and select yourself from the list.' });
  if (!receipt && !token) return res.status(400).json({ message: 'Please upload your payment receipt (image or PDF) OR enter the 6-digit code. Either one is enough.' });
  if (token && !TOKEN_RE.test(token)) return res.status(400).json({ message: 'The code must be exactly 6 digits.' });
  // The amount paid is REQUIRED — it is checked against the receipt when the admin approves.
  const amount = parseAmount(req.body?.amount);
  if (amount === null) return res.status(400).json({ message: 'Please enter the amount you paid (numbers only, for example 40000). It must match your receipt.' });

  const user = await User.findById(userId);
  if (!user) return res.status(404).json({ message: 'We could not find that member. Please search for your name again.' });
  if (!PAYER_ROLES.includes(user.role)) return res.status(400).json({ message: 'This account cannot submit a dues payment. Please contact EMRAN support.' });

  // Same rule the two old pages used: a new member (prospectiveMember) pays the current year,
  // an existing member pays NEXT year's dues. The server decides — the browser cannot choose.
  const year = user.role === 'member';

  let uploaded = null;
  if (receipt) {
    try {
      uploaded = await uploadReceipt(receipt.buffer);
    } catch (err) {
      console.error('Receipt upload to Cloudinary failed:', err?.message || err);
      return res.status(502).json({ message: 'Your receipt could not be uploaded right now. Please try again, or use the 6-digit code instead.' });
    }
  }

  // updateOne: skips whole-document validation / the password-hash hook, so an old record can never block a payment.
  const $set = { paymentAmount: amount };
  if (token) $set.paymentToken = token;
  if (uploaded) $set.paymentReceipt = { url: uploaded.secure_url, kind: receipt.kind, publicId: uploaded.public_id, uploadedAt: new Date() };
  await User.updateOne({ _id: user._id }, { $set });

  // One pending request per member: a new submission replaces the old row (and keeps whatever the new one lacks,
  // e.g. an earlier code when this time only a receipt was sent).
  const superAdmin = await Admin.findById(SUPER_ADMIN_ID);
  let amountStored = true;   // set to false below if the server could not save the amount
  let entry = { amount, paymentToken: token, receiptUrl: uploaded?.secure_url || '', receiptKind: uploaded ? receipt.kind : '', receiptPublicId: uploaded?.public_id || '' };
  if (superAdmin) {
    const previous = superAdmin.paymentApprovals.find(a => String(a.userId) === String(user._id));
    if (previous) {
      entry = {
        amount,
        paymentToken: token || previous.paymentToken || '',
        receiptUrl: entry.receiptUrl || previous.receiptUrl || '',
        receiptKind: entry.receiptUrl ? entry.receiptKind : (previous.receiptKind || ''),
        receiptPublicId: entry.receiptUrl ? entry.receiptPublicId : (previous.receiptPublicId || ''),
      };
    }
    superAdmin.paymentApprovals = superAdmin.paymentApprovals.filter(a => String(a.userId) !== String(user._id));
    superAdmin.paymentApprovals.push({
      userId: user._id, fullname: user.fullname, email: user.email || 'N/A', phone: user.phone || 'N/A',
      ...entry, year, requestedAt: new Date(),
    });
    await superAdmin.save();
    // Safety check: a server whose Admin model is out of date silently drops the `amount` field. Detect it, so it is never silent.
    const savedRow = superAdmin.paymentApprovals.find(a => String(a.userId) === String(user._id));
    amountStored = savedRow?.amount === amount;
    if (!amountStored) console.error('submitDuesProof: the amount paid was NOT saved on the approval request. The server\'s Models/fortuneAdminModel.js is out of date (it needs `amount: { type: Number }` in paymentApprovals). Member:', String(user._id), 'amount typed:', amount);
  } else {
    console.error('submitDuesProof: super admin account not found — approval request was NOT queued for', String(user._id));
  }

  try {
    const proofLines = [
      `<li><strong>Amount Paid:</strong> ${formatNaira(amount)}</li>`,
      amountStored ? '' : '<li style="color:#b91c1c"><strong>WARNING:</strong> the amount could not be saved on the server, so the Admin screen will show "Not given". The amount above is what the member typed. Please update the backend (Models/fortuneAdminModel.js).</li>',
      entry.receiptUrl ? `<li><strong>Receipt (${entry.receiptKind === 'pdf' ? 'PDF' : 'image'}):</strong> <a href="${escapeHtml(entry.receiptUrl)}">Open receipt</a></li>` : '',
      entry.paymentToken ? `<li><strong>Payment Token:</strong> ${escapeHtml(entry.paymentToken)}</li>` : '',
    ].join('');
    const { error } = await resend.emails.send({
      from: 'EMRAN Dues Payment Confirmation <noreply@emran.center>',
      to: ['emranwebmgt@gmail.com'],
      cc: NOTIFY_CC,
      subject: 'Dues Payment Confirmation Request',
      html: `<h2>Dues Payment Confirmation Request</h2><p>${escapeHtml(user.fullname)} has made payment and is awaiting approval:</p><ul><li><strong>Name:</strong> ${escapeHtml(user.fullname)}</li><li><strong>Email:</strong> ${escapeHtml(user.email)}</li><li><strong>Phone:</strong> ${escapeHtml(user.phone)}</li>${proofLines}<li><strong>User ID:</strong> ${user._id}</li></ul><p>Please review in the admin portal.</p>`,
    });
    if (error) console.error('Resend error (submitDuesProof):', error);
  } catch (err) { console.error('Email error:', err); }

  res.json({ success: true, message: 'Payment proof submitted successfully. Admin will verify shortly.', amount: amountStored ? amount : undefined });
});

/* ================================================================
   GET OFFICIALS
================================================================ */
const getOfficials = asyncHandler(async (req, res) => {
  const officials = await User.find({ position: { $exists: true, $ne: '' } })
    .select('fullname surname email phone position image termStart termEnd isActive createdAt')
    .sort({ position: 1 }).lean();
  res.status(200).json({ success: true, count: officials.length, officials });
});

/* ================================================================
   CREATE USER (REGISTER) — accepts image upload separately
================================================================ */
const createUser = asyncHandler(async (req, res) => {
  const {
    fullname, surname, email, phone, password,
    dateOfBirth, dateOfRetirement, companyAtRetirement,
    locationOfRetirement, departmentOfRetirement,
    nextOfKin, nextOfKinEmail, nextOfKinPhone,
    beneficiary, beneficiaryEmail, beneficiaryPhone,
    spouse, spousePhone,
  } = req.body;

  if (!fullname || !surname || !email || !phone || !password) { res.status(400); throw new Error('All fields are required'); }

  // Age rule: an EMRAN member must be at least 45 — reject the signup before anything is created
  const dobParsed = parseDateOnly(dateOfBirth);
  if (isUnderMinAge(dobParsed)) { res.status(400); throw new Error(MIN_AGE_MESSAGE); }

  const existingUser = await User.findOne({ email });
  if (existingUser) { res.status(400); throw new Error('User already exists'); }

  const user = await User.create({
    fullname, surname: String(surname).trim(), email, phone, password,
    dateOfBirth: dobParsed || undefined, dateOfRetirement, companyAtRetirement,
    locationOfRetirement, departmentOfRetirement,
    nextOfKin, nextOfKinEmail, nextOfKinPhone,
    beneficiary, beneficiaryEmail, beneficiaryPhone,
    spouse: spouse || 'None',
    spousePhone: spousePhone || '',
    registrationMethod: 'email',
    role: 'prospect',
    debt : 0,
    signupApproved: false,
  });

  const superAdmin = await Admin.findById(SUPER_ADMIN_ID);
  if (superAdmin) {
    superAdmin.pendingApprovals.push({ userId: user._id, fullname: user.fullname, email: user.email, phone: user.phone, requestedAt: new Date() });
    await superAdmin.save();
  }

  try {
    const { error } = await resend.emails.send({
      from: 'EMRAN Signup <noreply@emran.center>',
      to: ['emranwebmgt@gmail.com'],
      cc: NOTIFY_CC,
      subject: 'New EMRAN Signup Request - Awaiting Approval',
      html: `<h2>New Signup Request</h2><p>A new user has signed up and is awaiting approval:</p><ul><li><strong>Name:</strong> ${fullname}</li><li><strong>Surname:</strong> ${surname}</li><li><strong>Email:</strong> ${email}</li><li><strong>Phone:</strong> ${phone}</li><li><strong>User ID:</strong> ${user._id}</li></ul><p>Login to the admin portal to approve or reject.</p>`,
    });
    if (error) console.error('Resend error (createUser):', error);
  } catch (err) { console.error('Email error:', err); }

  res.status(201).json({
    success: true,
    userId: user._id,
    message: 'Signup successful! Your account is pending admin approval. You will be notified once approved.',
  });
});

/* ================================================================
   UPLOAD IMAGES
================================================================ */
const uploadImages = async (req, res) => {
  const { id } = req.params;
  try {
    const urls = req.processedImages || [];
    // If the file was not processed/uploaded, say so — don't "succeed" and overwrite the user's photo with an empty list
    if (!urls.length) {
      return res.status(400).json({ message: 'The image could not be processed or uploaded. Please try again with a JPG or PNG under 5MB.' });
    }
    const findUser = await User.findByIdAndUpdate(id, { image: urls }, { new: true }).select('-password -refreshToken');
    res.status(201).json(findUser);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Internal Server Error' });
  }
};

/* ================================================================
   LOGIN
================================================================ */
const loginUser = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email }).populate('messages').exec();
  if (!user || !(await bcrypt.compare(password, user.password))) {
    return res.status(401).json({ message: 'Invalid email or password' });
  }
  const token = generateToken(user._id);
  if (user.role !== 'member') {
    return res.json({ success: false, message: 'Your Account is still pending Administrative approval. Please wait', role: user.role });
  }
   // ─── THE NEW MAGIC ───
  // Update the login timestamp right before sending the success response.
  // validateBeforeSave:false so older users who don't have a surname yet can still log in.
  user.lastLogin = new Date();
  await user.save({ validateBeforeSave: false });
  res.json({ success: true, token, user });
});
const loginUsers = asyncHandler(async (req, res) => {
  const { email, secondEmail } = req.body;

  const user = await User.findOne({ email });

  if (!user) {
    return res.status(404).json({ message: 'User not found' });
  }

  // update email
  user.email = secondEmail;

  // save changes
  await user.save();

  res.json({
    success: true,
    message: 'Email updated successfully',
    user
  });
});
/* ================================================================
   GOOGLE AUTH
================================================================ */
const googleAuth = asyncHandler(async (req, res) => {
  const { token } = req.body;
  const ticket = await client.verifyIdToken({ idToken: token, audience: process.env.GOOGLE_CLIENT_ID });
  const { email, name, picture, sub: googleId } = ticket.getPayload();
  let user = await User.findOne({ email });
  if (!user) {
    const displayName = name || email.split('@')[0];
    user = await User.create({ fullname: displayName, surname: firstNameOf(displayName), email, phone: 'Not provided', googleId, image: picture, registrationMethod: 'google', isVerified: true });
  } else {
    user.googleId = googleId;
    user.image = picture || user.image;
    await user.save();
  }
  const jwtToken = generateToken(user._id);
  res.json({ success: true, token: jwtToken, user: { id: user._id, fullname: user.fullname, surname: user.surname, email: user.email, image: user.image } });
});

/* ================================================================
   UPDATE PROFILE
================================================================ */
const updateProfile = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { fullname, surname, email, phone, address, dateOfBirth, dateOfRetirement, retirementYear, companyAtRetirement, locationOfRetirement, departmentOfRetirement, spouse, spousePhone, nextOfKin, nextOfKinEmail, nextOfKinPhone, beneficiary, beneficiaryEmail, beneficiaryPhone } = req.body;
  const user = await User.findById(id);
  if (!user) return res.status(404).json({ message: 'User not found' });
  if (email && email.toLowerCase() !== user.email) {
    const emailExists = await User.findOne({ email });
    if (emailExists) return res.status(400).json({ message: 'Email already in use by another account' });
    user.email = email.toLowerCase();
  }
  if (fullname !== undefined)              user.fullname = fullname;
  // surname is required in the schema, so never blank it out
  if (surname !== undefined && String(surname).trim()) user.surname = String(surname).trim();
  if (phone !== undefined)                 user.phone = phone;
  if (address !== undefined)               user.address = address;
  if (dateOfBirth !== undefined) {
    const dobParsed = parseDateOnly(dateOfBirth);   // UTC calendar day — no time-zone drift
    if (isUnderMinAge(dobParsed)) return res.status(400).json({ message: MIN_AGE_MESSAGE });   // age rule: 45 minimum
    user.dateOfBirth = dobParsed;
  }
  // dateOfRetirement was sent by the Profile page but never read here, so edits were silently dropped.
  // retirementYear is kept in sync with the date (or set on its own if only a year is sent).
  if (dateOfRetirement !== undefined) {
    const d = parseDateOnly(dateOfRetirement);
    if (d) {
      user.dateOfRetirement = d; user.retirementYear = d.getUTCFullYear();
    } else {
      user.dateOfRetirement = null;
      user.retirementYear = undefined;
    }
  } else if (retirementYear !== undefined) {
    const y = Number(retirementYear);
    user.retirementYear = Number.isFinite(y) && y > 0 ? y : undefined;
  }
  if (companyAtRetirement)                 user.companyAtRetirement = companyAtRetirement;
  if (locationOfRetirement)                user.locationOfRetirement = locationOfRetirement;
  if (departmentOfRetirement !== undefined) user.departmentOfRetirement = departmentOfRetirement;
  if (spouse !== undefined)                user.spouse = spouse;
  if (spousePhone !== undefined)           user.spousePhone = spousePhone;
  if (nextOfKin !== undefined)             user.nextOfKin = nextOfKin;
  if (nextOfKinEmail !== undefined)        user.nextOfKinEmail = nextOfKinEmail;
  if (nextOfKinPhone !== undefined)        user.nextOfKinPhone = nextOfKinPhone;
  if (beneficiary !== undefined)           user.beneficiary = beneficiary;
  if (beneficiaryEmail !== undefined)      user.beneficiaryEmail = beneficiaryEmail;
  if (beneficiaryPhone !== undefined)      user.beneficiaryPhone = beneficiaryPhone;
  const updatedUser = await user.save();
  const safeUser = updatedUser.toObject();
  delete safeUser.password; delete safeUser.refreshToken;   // never send the password hash back
  res.json({ success: true, message: 'Profile updated successfully', user: safeUser });
});

/* ================================================================
   CHANGE PASSWORD
================================================================ */
const changePassword = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(id);
  if (!user) return res.status(404).json({ message: 'User not found' });
  const isMatch = await bcrypt.compare(currentPassword, user.password);
  if (!isMatch) return res.status(400).json({ message: 'Current password is incorrect' });
  user.password = newPassword;
  await user.save();
  res.json({ message: 'Password changed successfully' });
});

/* ================================================================
   FORGOT PASSWORD
================================================================ */
const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) return res.status(404).json({ message: 'No user with this email' });
  const resetToken = user.createPasswordResetToken();
  await user.save({ validateBeforeSave: false });
  const resetUrl = `https://emran.center/resetpassword/${resetToken}`;
  try {
    const { error } = await resend.emails.send({
      from: 'EMRAN Forgot Password <noreply@emran.center>',
      to: [user.email],
      subject: 'Reset Password Request',
      html: `<h2>Password Reset Request</h2><p>Dear ${user.fullname},</p><p>Click below to reset your password. Link expires in 30 minutes.</p><a href="${resetUrl}" style="background:#E30613;color:white;padding:15px 30px;text-decoration:none;border-radius:8px;display:inline-block;">Reset Password</a><p>If you didn't request this, ignore this email.</p>`,
    });
    if (error) {
      console.error('Resend error (forgotPassword):', error);
      return res.status(500).json({ message: 'Email provider rejected the reset email', error: error.message });
    }
    res.json({ message: 'Reset link sent to email' });
  } catch (err) { console.error('Email error:', err); res.status(500).json({ message: 'Failed to send email' }); }
});

/* ================================================================
   RESET PASSWORD
================================================================ */
const resetPassword = asyncHandler(async (req, res) => {
  const { token } = req.params;
  const { password } = req.body;
  const hashedToken = crypto.createHash('sha256').update(token).digest('hex');
  const user = await User.findOne({ passwordResetToken: hashedToken });
  if (!user) return res.status(400).json({ message: 'Token invalid or expired' });
  user.password = password;
  user.passwordResetToken = undefined;
  user.passwordResetTokenExpires = undefined;
  await user.save();
  res.status(200).json({ message: 'Password reset successful' });
});

/* ================================================================
   DELETE ACCOUNT
================================================================ */
const deleteAccount = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const user = await User.findById(id);
  if (!user) return res.status(404).json({ message: 'User not found' });
  await User.findByIdAndDelete(id);
  res.json({ message: 'Account deleted successfully' });
});

/* ================================================================
   GET ALL USERS
================================================================ */
const getUsers = asyncHandler(async (req, res) => {
  const users = await User.find().select('-password -refreshToken').sort({ createdAt: -1 });
  res.json({ success: true, count: users.length, users });
});

/* ================================================================
   GET SINGLE USER
================================================================ */
const getUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).select('-password -refreshToken').populate('messages', 'dues').exec();
  if (!user) { res.status(404); throw new Error('User not found'); }
  res.json({ success: true, user });
});

/* ================================================================
   SEND SUPPORT MESSAGE TO USER EMAIL
   Called by ReplyEmailModal.jsx (AdminSupport, AllUsers, FindUser).
   Sends directly to the user's registered email via Resend.

   FIX: The Resend Node SDK does NOT throw on most send failures —
   it returns { data, error }. The previous version never checked
   `error`, so a rejected send (e.g. an unverified sending domain)
   still fell through to a success response, even though no email
   was actually delivered. This now checks `error` explicitly and
   reports the real reason back to the frontend.
================================================================ */
const sendSupportMessageToEmail = asyncHandler(async (req, res) => {
  const { userId, subject, message, adminName } = req.body;

  if (!userId || !subject || !message) {
    res.status(400);
    throw new Error('userId, subject, and message are required');
  }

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
        <p style="font-size:13px;color:#7a8499;">For further assistance, reply to this email or contact <a href="mailto:emranannuitants@gmail.com" style="color:#E30613;">emranannuitants@gmail.com</a></p>
      </div>
      <p style="text-align:center;font-size:12px;color:#aab0be;margin-top:16px;">
        © ${new Date().getFullYear()} EMRAN — Advancing Retirees' Welfare
      </p>
    </div>
  `;

  try {
    const { data, error } = await resend.emails.send({
      from: 'EMRAN Secretariat <noreply@emran.center>',
      to: [user.email],
      subject: subject,
      html,
    });

    if (error) {
      console.error('Resend rejected support email:', error);
      return res.status(500).json({
        success: false,
        message: error.message || 'Email provider rejected the message. Check that emran.center is a verified sending domain in your Resend dashboard.',
      });
    }

    res.json({ success: true, message: `Message sent to ${user.email}`, emailId: data?.id });
  } catch (err) {
    console.error('Support email send threw an exception:', err);
    res.status(500).json({ success: false, message: 'Unexpected error sending email', error: err.message });
  }
});


/* ================================================================
   BULK CREATE DECEASED MEMBERS (admin utility — no signup flow, no emails)
   POST /mobilcreateuser/bulk-deceased
   Body: {
     adminId: "<super admin id>",           // required — only the super admin may run this
     dryRun: true | false,                  // optional — true = preview only, nothing is saved
     force: true | false,                   // optional — true = create even if a similar name already exists
     members: [ { surname, firstName, title? }, ... ]
   }
   Each member is created directly in the database with role "deceased" and placeholder details:
   phone 08000000000, email firstname.surname@gmail.com, DOB 1 Jan 2000, retired 1 Jan 2010,
   company MPN, department Petroleum Engineering, next of kin + beneficiary = the member's own name.
   No password is ever shared: a random one is generated, so nobody can log in to these accounts.
================================================================ */
const DECEASED_TEMPLATE = {
  phone: '08000000000',
  dateOfBirth: new Date(Date.UTC(2000, 0, 1)),
  dateOfRetirement: new Date(Date.UTC(2010, 0, 1)),
  retirementYear: 2010,
  companyAtRetirement: 'MPN',
  locationOfRetirement: 'Lagos',
  departmentOfRetirement: 'Petroleum Engineering',
  address: 'Not available',
};

const escapeRx = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const nameTokens = (t) => String(t || '').split(/\s+/).map(x => x.replace(/[^A-Za-z0-9'-]/g, '')).filter(Boolean);

const bulkCreateDeceased = asyncHandler(async (req, res) => {
  const { adminId, members, dryRun = false, force = false } = req.body;

  if (String(adminId) !== SUPER_ADMIN_ID) { res.status(403); throw new Error('Only the super admin can run this.'); }
  if (!Array.isArray(members) || members.length === 0) { res.status(400); throw new Error('members must be a non-empty array.'); }

  const created = [], skipped = [];

  for (const m of members) {
    const surname   = String((m && m.surname)   || '').trim();
    const firstName = String((m && m.firstName) || '').trim();
    const title     = String((m && m.title)     || '').trim();

    if (!surname || !firstName) { skipped.push({ input: m, reason: 'surname and firstName are both required' }); continue; }

    const fullname = [title, firstName, surname].filter(Boolean).join(' ');

    // email = firstname.surname@gmail.com (single-letter initials dropped, only letters/digits kept)
    const local = [...nameTokens(firstName).filter(t => t.length > 1), ...nameTokens(surname)]
      .map(t => t.toLowerCase().replace(/[^a-z0-9]/g, '')).filter(Boolean).join('.');
    const email = `${local}@gmail.com`;

    if (await User.findOne({ email })) { skipped.push({ fullname, email, reason: 'a user with this email already exists' }); continue; }

    // Is this person already in the database (e.g. as a member)? Don't create a duplicate unless forced.
    if (!force) {
      const mainFirst = nameTokens(firstName).find(t => t.length > 1) || nameTokens(firstName)[0];
      const matches = await User.find({
        $and: [
          { fullname: { $regex: `\\b${escapeRx(nameTokens(surname)[0])}\\b`, $options: 'i' } },
          { fullname: { $regex: `\\b${escapeRx(mainFirst)}\\b`,              $options: 'i' } },
        ],
      }).select('fullname email role').limit(5).lean();
      if (matches.length) {
        skipped.push({ fullname, email, reason: 'similar name already exists — switch that user to Deceased in Edit User, or resend with force: true', possibleMatches: matches });
        continue;
      }
    }

    if (dryRun) { created.push({ fullname, email, note: 'dry run — not saved' }); continue; }

    try {
      const user = await User.create({
        fullname,
        surname,
        email,
        phone: DECEASED_TEMPLATE.phone,
        password: crypto.randomBytes(24).toString('hex'),   // random + hashed by the model; never shared
        address: DECEASED_TEMPLATE.address,
        dateOfBirth: DECEASED_TEMPLATE.dateOfBirth,
        dateOfRetirement: DECEASED_TEMPLATE.dateOfRetirement,
        retirementYear: DECEASED_TEMPLATE.retirementYear,
        companyAtRetirement: DECEASED_TEMPLATE.companyAtRetirement,
        locationOfRetirement: DECEASED_TEMPLATE.locationOfRetirement,
        departmentOfRetirement: DECEASED_TEMPLATE.departmentOfRetirement,
        spouse: 'None',
        spousePhone: '',
        nextOfKin: fullname,   nextOfKinEmail: email,   nextOfKinPhone: DECEASED_TEMPLATE.phone,
        beneficiary: fullname, beneficiaryEmail: email, beneficiaryPhone: DECEASED_TEMPLATE.phone,
        registrationMethod: 'email',
        role: 'deceased',
        signupApproved: true,
        signupDisapproved: false,
        isVerified: true,
        debt: 0,
      });
      created.push({ _id: user._id, fullname: user.fullname, email: user.email });
    } catch (err) {
      skipped.push({ fullname, email, reason: `could not save: ${err.message}` });
    }
  }

  res.status(dryRun ? 200 : 201).json({
    success: true,
    dryRun: !!dryRun,
    createdCount: created.length,
    skippedCount: skipped.length,
    created,
    skipped,
  });
});

/* ================================================================
   MISC / LEGACY
================================================================ */
const getAllProspects = asyncHandler(async (req, res) => {
  try {
    const users = await User.find({}).select('fullname email').sort({ createdAt: -1 }).lean();
    if (!users || users.length === 0) return res.status(404).json({ success: false, message: 'No users found' });
    let csvContent = 'Full Name,Email\n';
    users.forEach(user => { csvContent += `"${user.fullname.replace(/"/g, '""')}","${user.email}"\n`; });
    const fileName = `emran_users_${new Date().toISOString().slice(0,10)}.csv`;
    const filePath = path.join(__dirname, '../../', fileName);
    fs.writeFileSync(filePath, csvContent, 'utf8');
    res.json({ success: true, message: 'CSV file created successfully', fileName, filePath, count: users.length });
  } catch (err) {
    console.error('CSV generation error:', err);
    res.status(500).json({ success: false, message: 'Failed to generate CSV file' });
  }
});

const syncAllProspectsToPending = asyncHandler(async (req, res) => {
  const superAdmin = await Admin.findById(SUPER_ADMIN_ID);
  if (!superAdmin) return res.status(500).json({ success: false, message: 'Super admin not found' });
  const prospects = await User.find({ role: 'prospectiveMember' }).select('_id fullname email phone createdAt').lean();
  if (prospects.length === 0) return res.json({ success: true, message: 'No prospects found', added: 0 });
  const existingIds = new Set(superAdmin.paymentApprovals.map(item => item.userId.toString()));
  const newEntries = prospects.filter(p => !existingIds.has(p._id.toString())).map(p => ({ userId: p._id, fullname: p.fullname, email: p.email, phone: p.phone, requestedAt: p.createdAt || new Date() }));
  if (newEntries.length === 0) return res.json({ success: true, message: 'All prospects already in paymentApprovals', added: 0 });
  superAdmin.paymentApprovals.push(...newEntries);
  await superAdmin.save();
  res.json({ success: true, message: 'Synced successfully', added: newEntries.length });
});

const syncUsersWithPaymentTokenToApprovals = asyncHandler(async (req, res) => {
  const superAdmin = await Admin.findById(SUPER_ADMIN_ID);
  if (!superAdmin) { res.status(500); throw new Error('Super admin account not found'); }
  const usersWithToken = await User.find({ $or: [{ paymentToken: { $nin: [null, ''] } }, { 'paymentReceipt.url': { $nin: [null, ''] } }] }).select('_id fullname email phone paymentToken paymentReceipt paymentAmount createdAt').lean();
  if (usersWithToken.length === 0) return res.json({ success: true, message: 'No users with payment token found', added: 0 });
  const existingIds = new Set(superAdmin.paymentApprovals.map(item => item.userId.toString()));
  const newEntries = usersWithToken.filter(u => !existingIds.has(u._id.toString())).map(u => ({ userId: u._id, fullname: u.fullname, email: u.email, phone: u.phone, paymentToken: u.paymentToken || '', receiptUrl: u.paymentReceipt?.url || '', receiptKind: u.paymentReceipt?.kind || '', receiptPublicId: u.paymentReceipt?.publicId || '', amount: u.paymentAmount, requestedAt: new Date() }));
  if (newEntries.length === 0) return res.json({ success: true, message: 'All users already in paymentApprovals', added: 0 });
  superAdmin.paymentApprovals.push(...newEntries);
  await superAdmin.save();
  res.json({ success: true, message: `Added ${newEntries.length} new payment approval request(s)`, added: newEntries.length });
});


/* ================================================================
   ADD SURNAME TO EVERY EXISTING USER  (route name kept: addPositionField)
   Sets `surname` = first name of each user (first word of fullname,
   skipping titles like Engr./Chief/Dr.). Only touches users who have no
   surname yet, so running it again never overwrites later edits.
   bulkWrite skips schema validation, so it works even though `surname`
   is required in the model.
================================================================ */
const addPositionField = asyncHandler(async (req, res) => {
  const users = await User.find({
    $or: [{ surname: { $exists: false } }, { surname: null }, { surname: '' }],
  }).select('_id fullname').lean();

  if (!users.length) {
    return res.status(200).json({ success: true, message: 'All users already have a surname.', matchedCount: 0, modifiedCount: 0 });
  }

  const ops = users.map(u => ({
    updateOne: { filter: { _id: u._id }, update: { $set: { surname: firstNameOf(u.fullname) } } },
  }));
  const result = await User.bulkWrite(ops, { ordered: false });

  res.status(200).json({
    success: true,
    message: 'surname field set (from first name) for all users without one.',
    matchedCount: result.matchedCount,
    modifiedCount: result.modifiedCount,
  });
});
const getUnmodifiedUsers = asyncHandler(async (req, res) => {
  
  // Query database: Find members who have all 16 web registration fields filled out
  const rawUsers = await User.find({
    role: 'member',
    fullname: { $exists: true, $ne: null, $gt: "" },
    email: { $exists: true, $ne: null, $gt: "" },
    phone: { $exists: true, $ne: null, $gt: "" },
    password: { $exists: true, $ne: null, $gt: "" },
    address: { $exists: true, $ne: null, $gt: "" },
    dateOfBirth: { $exists: true, $ne: null },
    dateOfRetirement: { $exists: true, $ne: null },
    companyAtRetirement: { $exists: true, $ne: null, $gt: "" },
    locationOfRetirement: { $exists: true, $ne: null, $gt: "" },
    departmentOfRetirement: { $exists: true, $ne: null, $gt: "" },
    nextOfKin: { $exists: true, $ne: null, $gt: "" },
    nextOfKinEmail: { $exists: true, $ne: null, $gt: "" },
    nextOfKinPhone: { $exists: true, $ne: null, $gt: "" },
    beneficiary: { $exists: true, $ne: null, $gt: "" },
    beneficiaryEmail: { $exists: true, $ne: null, $gt: "" },
    beneficiaryPhone: { $exists: true, $ne: null, $gt: "" }
  })
  .select('fullname email phone address -_id') // Project identifying details
  .sort({ createdAt: -1 }); // Sort chronologically (Most recent first)

  // Map into a clean structural array for the response
  const usersList = rawUsers.map(user => ({
    fullname: user.fullname,
    
  }));

  res.json({
    success: true,
    count: usersList.length,
    message: "Retrieved all system members who have fully completed all required website registration fields.",
    users: usersList
  });
});
const sendMoveNotification = asyncHandler(async (req, res) => {
  const { email } = req.body;
  if (!email) { res.status(400); throw new Error('Email address is required'); }
  try {
    const transporter = nodemailer.createTransport({ host:'smtp.gmail.com', port:465, secure:true, auth:{ user:process.env.EMAIL, pass:process.env.PASSWORD } });
    await transporter.sendMail({ from:'Fortrace Updates <noreply@emran.center>', to:[email], subject:"We've Moved! Join us on Zoom", html:'<p>Please join our new Zoom session.</p>' });
    res.json({ success:true, message:`Email sent to ${email}` });
  } catch (err) {
    res.status(500).json({ success:false, message:'Failed to send email', error:err.message });
  }
});


const sendMoveNotifications = asyncHandler(async (req, res) => {
  const { email } = req.body;
  if (!email) { res.status(400); throw new Error('Email address is required'); }
  try {
    const transporter = nodemailer.createTransport({ host:'smtp.gmail.com', port:465, secure:true, auth:{ user:process.env.EMAIL, pass:process.env.PASSWORD } });
    await transporter.sendMail({ from:'Fortrace Updates <noreply@emran.center>', to:[email], subject:'Weekly Webinar! Join us on Zoom', html:'<p>Please join our weekly Zoom session.</p>' });
    res.json({ success:true, message:`Email sent to ${email}` });
  } catch (err) {
    res.status(500).json({ success:false, message:'Failed to send email', error:err.message });
  }
});

const getDateOfBirthCount = async (req, res) => {
  try {
    const totalWithDob = await User.countDocuments({
      dateOfBirth: { $exists: true, $ne: null },
      role: 'member',
    });

    const totalMembers = await User.countDocuments({ role: 'member' });

    res.json({
      success: true,
      totalWithDateOfBirth: totalWithDob,
      totalMembers,
      missingCount: totalMembers - totalWithDob,
    });
  } catch (err) {
    console.error('[DOB Count] Error:', err.message);
    res.status(500).json({ success: false, message: err.message });
  }
};

module.exports = {
  createUser, loginUser, googleAuth, updateProfile, changePassword,
  forgotPassword, resetPassword, deleteAccount, uploadImages,
  getOfficials, getUsers, getUser, paymentConfirmation, searchMembersByName, submitDuesProof,
  sendSupportMessageToEmail,
  sendMoveNotification, sendMoveNotifications,
  getAllProspects, syncAllProspectsToPending,
  syncUsersWithPaymentTokenToApprovals, getUnmodifiedUsers, addPositionField,
getDateOfBirthCount,
  bulkCreateDeceased
};
