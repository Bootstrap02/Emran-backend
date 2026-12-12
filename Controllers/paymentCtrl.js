



// Controllers/paymentCtrl.js

const asyncHandler   = require('express-async-handler');
const PaymentRequest = require('../Models/paymentRequestModel');
const FinancialLog   = require('../Models/financialLogModel');
const Admin          = require('../Models/fortuneAdminModel');
const { Resend }     = require('resend');
const crypto         = require('crypto');
const { TREASURER_SIG_B64, SECRETARY_SIG_B64 } = require('../Utils/signatures');
const { generatePaymentPDF }                    = require('../Utils/generatePaymentPDF');
const { sendBankInstruction }                  = require('../Utils/bankMailer');
const { getBankProfile, isBankPending, letterBankName, TBC } = require('../Utils/bankRouting');
const { getOfficerEmail, getOfficerEmailSafe, getExcoRecipients, getPositionHolders, matchesOffice, isEmail } = require('../Utils/officers');

const resend = new Resend(process.env.EMRAN_RESEND_API_KEY);

// President / Secretary / Treasurer emails are NO LONGER hard-coded: they are looked up from the member whose
// `position` matches (Utils/officers.js), so they follow elections. The env vars below are only a last-resort fallback.
const PRESIDENT_FALLBACK = process.env.PRESIDENT_EMAIL;
const SECRETARY_FALLBACK = process.env.SECRETARY_EMAIL;
const TREASURER_FALLBACK = process.env.TREASURER_EMAIL;
const ANNUITANTS_EMAIL = (process.env.ANNUITANTS_EMAIL || 'emranannuitants@gmail.com').trim();
const ADMIN_URL        = 'https://emran-admin.vercel.app';

// ── Helpers ──────────────────────────────────────────────────────────────────

const toWords = (num) => {
  const ones = ['','One','Two','Three','Four','Five','Six','Seven','Eight','Nine',
    'Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen',
    'Seventeen','Eighteen','Nineteen'];
  const tens = ['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'];
  if (num === 0) return 'Zero';
  const chunk = (n) => {
    if (n < 20) return ones[n];
    if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '');
    return ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + chunk(n % 100) : '');
  };
  let result = '';
  if (num >= 1000000) { result += chunk(Math.floor(num / 1000000)) + ' Million '; num %= 1000000; }
  if (num >= 1000)    { result += chunk(Math.floor(num / 1000)) + ' Thousand '; num %= 1000; }
  if (num > 0)        { result += chunk(num); }
  return result.trim() + ' Naira Only';
};

const emailWrapper = (content) => `
<div style="font-family:Arial,sans-serif;max-width:650px;margin:0 auto;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;">
  <div style="background:#001F5B;padding:24px 32px;">
    <h2 style="color:#fff;margin:0;font-size:20px;">EMRAN Payment Management System</h2>
  </div>
  <div style="padding:32px;background:#f9fafb;">${content}</div>
  <div style="background:#E30613;padding:12px 32px;text-align:center;">
    <p style="color:#fff;margin:0;font-size:12px;">EMRAN • emranannuitants@gmail.com • +234 906 941 2463</p>
  </div>
</div>`;

const requestTable = (pr) => `
<table style="width:100%;border-collapse:collapse;margin:16px 0;background:#fff;">
  <tr><td style="padding:10px 14px;background:#f3f4f6;font-weight:bold;width:40%;font-size:13px;">Reference</td><td style="padding:10px 14px;font-size:13px;">${pr.requestRef}</td></tr>
  <tr><td style="padding:10px 14px;background:#f3f4f6;font-weight:bold;font-size:13px;">Requested By</td><td style="padding:10px 14px;font-size:13px;">${pr.requesterName} (${pr.requesterRole})</td></tr>
  <tr><td style="padding:10px 14px;background:#f3f4f6;font-weight:bold;font-size:13px;">Purpose</td><td style="padding:10px 14px;font-size:13px;">${pr.purpose}</td></tr>
  <tr><td style="padding:10px 14px;background:#f3f4f6;font-weight:bold;font-size:13px;">Amount</td><td style="padding:10px 14px;font-size:13px;color:#001F5B;font-weight:bold;">&#8358;${Number(pr.amount).toLocaleString()}</td></tr>
  <tr><td style="padding:10px 14px;background:#f3f4f6;font-weight:bold;font-size:13px;">Amount in Words</td><td style="padding:10px 14px;font-size:13px;">${pr.amountInWords}</td></tr>
  <tr><td style="padding:10px 14px;background:#f3f4f6;font-weight:bold;font-size:13px;">Beneficiary</td><td style="padding:10px 14px;font-size:13px;">${pr.beneficiaryName}</td></tr>
  <tr><td style="padding:10px 14px;background:#f3f4f6;font-weight:bold;font-size:13px;">Bank</td><td style="padding:10px 14px;font-size:13px;">${pr.beneficiaryBank}</td></tr>
  <tr><td style="padding:10px 14px;background:#f3f4f6;font-weight:bold;font-size:13px;">Account Number</td><td style="padding:10px 14px;font-size:13px;">${pr.beneficiaryAccount}</td></tr>
  ${pr.additionalDetails ? `<tr><td style="padding:10px 14px;background:#f3f4f6;font-weight:bold;font-size:13px;">Additional Details</td><td style="padding:10px 14px;font-size:13px;">${pr.additionalDetails}</td></tr>` : ''}
</table>`;

const actionButton = (label, url, color) =>
  `<a href="${url}" style="display:inline-block;background:${color || '#001F5B'};color:#fff;padding:14px 28px;border-radius:6px;text-decoration:none;font-weight:bold;font-size:14px;margin:8px 4px;">${label}</a>`;

// EMRAN payment instruction letter (HTML copy saved to the financial log).
// UBA letter = original wording. Zenith letter = same layout, Zenith wording + debit account (dummy until supplied).
const generatePaymentLetter = (pr, profile) => {
  profile = profile || getBankProfile(pr.beneficiaryBank, pr.amount);
  const date = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  return `
<div style="font-family:'Times New Roman',Times,serif;max-width:680px;margin:0 auto;padding:48px;line-height:1.8;color:#000;">
  <p style="font-size:13px;margin:0 0 24px 0;">${date}</p>
  <p style="font-size:13px;margin:0 0 24px 0;">Dear Sir/Ma,</p>
  <p style="font-size:14px;font-weight:bold;margin:0 0 16px 0;">TRANSFER INSTRUCTIONS</p>
  <p style="font-size:13px;margin:0 0 6px 0;">Please take this as our instruction to pay the sum <strong>N ${Number(pr.amount).toLocaleString()}.00</strong><br/>(${pr.amountInWords})</p>
  <p style="font-size:13px;margin:0 0 16px 0;">to the account details below and debit our Account number <strong>${profile.debitAccount}</strong> accordingly:</p>
  <div style="margin-left:32px;margin-bottom:24px;">
    <p style="font-size:13px;font-weight:bold;margin:2px 0;">Beneficiary: ${pr.beneficiaryName}</p>
    <p style="font-size:13px;font-weight:bold;margin:2px 0;">Account Number: ${pr.beneficiaryAccount}</p>
    <p style="font-size:13px;font-weight:bold;margin:2px 0;">Bank: ${letterBankName(pr, profile)}</p>
    <p style="font-size:13px;font-weight:bold;margin:2px 0;">TRANSACTION NARRATION: ${pr.purpose}</p>
  </div>
  <p style="font-size:13px;margin:0 0 8px 0;">Yours faithfully,</p>
  <p style="font-size:13px;font-weight:bold;margin:0 0 32px 0;">For: EXXONMOBIL RETIREES ASSOCIATION (EMRAN)</p>
  <table style="width:100%;font-size:13px;border-collapse:collapse;">
    <tr>
      <td style="width:50%;vertical-align:bottom;padding-right:24px;">
        <img src="${TREASURER_SIG_B64}" alt="Treasurer Signature" style="height:48px;display:block;margin-bottom:2px;" />
        <p style="border-top:1px solid #000;padding-top:4px;margin:0;"><strong>Mr. Fortunatus Udegbue</strong></p>
        <p style="margin:0;">Treasurer, EMRAN</p>
      </td>
      <td style="width:50%;vertical-align:bottom;">
        <img src="${SECRETARY_SIG_B64}" alt="Secretary Signature" style="height:48px;display:block;margin-bottom:2px;" />
        <p style="border-top:1px solid #000;padding-top:4px;margin:0;"><strong>Mr. Jafaru Mohammed</strong></p>
        <p style="margin:0;">Gen Secretary, EMRAN</p>
      </td>
    </tr>
  </table>
</div>`;
};

const generateOtpCode = () => crypto.randomInt(100000, 999999).toString();

/* ════════════════════════════════════════════════════════════════════════════
   OTP ENDPOINTS
════════════════════════════════════════════════════════════════════════════ */

// POST /mobilcreatepayment/:id/request-president-otp
const requestPresidentOtp = asyncHandler(async (req, res) => {
  const pr = await PaymentRequest.findById(req.params.id);
  if (!pr) { res.status(404); throw new Error('Payment request not found'); }
  if (pr.status !== 'PENDING') { res.status(400); throw new Error('Not awaiting presidential action'); }

  const code = generateOtpCode();
  pr.presidentOtp        = code;
  pr.presidentOtpExpires = new Date(Date.now() + 15 * 60 * 1000);
  await pr.save();

  await resend.emails.send({
    from:    'EMRAN Security <noreply@emran.center>',
    to:      [ANNUITANTS_EMAIL],
    subject: `OTP — Approve Payment ${pr.requestRef}`,
    html: emailWrapper(`
      <p>Dear Mr. President,</p>
      <p>Your one-time code to approve payment <strong>${pr.requestRef}</strong>:</p>
      <div style="text-align:center;margin:24px 0;">
        <span style="font-size:48px;font-weight:bold;letter-spacing:10px;color:#001F5B;">${code}</span>
      </div>
      <p style="color:#888;font-size:13px;">Expires in 15 minutes. Do not share.</p>
    `),
  });

  res.json({ success: true, message: 'OTP sent to President' });
});

// POST /mobilcreatepayment/:id/request-secretary-otp
const requestSecretaryOtp = asyncHandler(async (req, res) => {
  const pr = await PaymentRequest.findById(req.params.id);
  if (!pr) { res.status(404); throw new Error('Payment request not found'); }
  if (pr.status !== 'PRESIDENT_APPROVED') { res.status(400); throw new Error('Not awaiting secretary action'); }

  const code = generateOtpCode();
  pr.secretaryOtp        = code;
  pr.secretaryOtpExpires = new Date(Date.now() + 15 * 60 * 1000);
  await pr.save();

  await resend.emails.send({
    from:    'EMRAN Security <noreply@emran.center>',
    to:      [ANNUITANTS_EMAIL],
    subject: `OTP — Validate Payment ${pr.requestRef}`,
    html: emailWrapper(`
      <p>Dear General Secretary,</p>
      <p>Your one-time code to validate payment <strong>${pr.requestRef}</strong>:</p>
      <div style="text-align:center;margin:24px 0;">
        <span style="font-size:48px;font-weight:bold;letter-spacing:10px;color:#001F5B;">${code}</span>
      </div>
      <p style="color:#888;font-size:13px;">Expires in 15 minutes. Do not share.</p>
    `),
  });

  res.json({ success: true, message: 'OTP sent to Secretary' });
});

/* ════════════════════════════════════════════════════════════════════════════
   1. SUBMIT PAYMENT REQUEST
   POST /mobilcreatepayment/request/:adminId

   createPaymentRequest() is the shared core: the admin website calls it through
   submitRequest, and the 4-day milestone reminder calls it directly, so an automatic
   milestone request goes through exactly the same flow (President -> Secretary -> Treasurer).
════════════════════════════════════════════════════════════════════════════ */
// Resend allows max 50 recipients per email — send in chunks, BCC so EXCO addresses are not exposed to each other.
const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

const notifyExco = async (pr, { autoGenerated, presidentEmail, requesterEmail }) => {
  // ON by default. To switch the EXCO information notice off, set EXCO_NOTICE_ENABLED=false on Render and restart.
  if (String(process.env.EXCO_NOTICE_ENABLED || '').toLowerCase() === 'false') {
    console.log('[Payment] EXCO notice is switched off (EXCO_NOTICE_ENABLED=false) — skipped for', pr.requestRef);
    return;
  }
  // exclude the President (approver) and the requester (already gets their own confirmation email)
  const recipients = await getExcoRecipients([presidentEmail, requesterEmail, ANNUITANTS_EMAIL]);
  if (!recipients.length) { console.log('[Payment] No EXCO members to notify for', pr.requestRef); return; }

  const html = emailWrapper(`
    <p>Dear EXCO Member,</p>
    <p>${autoGenerated
      ? 'A milestone birthday payment request has been <strong>automatically generated</strong>.'
      : 'A new payment request has been submitted.'} It has been sent to the President for approval.</p>
    ${requestTable(pr)}
    <p style="font-size:12px;color:#888;">This notice is for your information only — no action is required from you. Only the President approves this stage; you will be contacted separately if your action is needed later in the process.</p>
  `);

  for (const batch of chunk(recipients.map((r) => r.email), 45)) {
    await resend.emails.send({
      from:    'EMRAN Payment System <noreply@emran.center>',
      to:      [ANNUITANTS_EMAIL],
      bcc:     batch,
      subject: `[For Information] Payment Request ${pr.requestRef}`,
      html,
    });
  }
  console.log(`[Payment] EXCO notice for ${pr.requestRef} sent to ${recipients.length} member(s)`);
};

const milestoneKey = (m) => `${String(m.email || '').toLowerCase()}|${m.year}|${m.age}`;

const createPaymentRequest = async (admin, body, { autoGenerated = false } = {}) => {
  const { purpose, amount, additionalDetails, isMilestone, milestoneMembers } = body;
  let { beneficiaryName, beneficiaryBank, beneficiaryAccount } = body;

  // Milestone requests may not have bank details yet (the member sends them to the annuitants).
  // They are filled in by the Treasurer before the instruction is released.
  if (isMilestone) {
    beneficiaryBank    = beneficiaryBank    || TBC;
    beneficiaryAccount = beneficiaryAccount || TBC;
  }

  if (!purpose || !amount || !beneficiaryName || !beneficiaryBank || !beneficiaryAccount) {
    const e = new Error('All required fields must be filled'); e.status = 400; throw e;
  }

  // Never pay the same milestone twice
  let keys = [];
  if (isMilestone && Array.isArray(milestoneMembers) && milestoneMembers.length) {
    const year = new Date().getFullYear();
    keys = milestoneMembers.map(m => milestoneKey({ ...m, year: m.year || year }));
    const dup = await PaymentRequest.findOne({
      milestoneKeys: { $in: keys },
      status: { $nin: ['PRESIDENT_DECLINED', 'SECRETARY_DECLINED', 'CANCELLED'] },
    });
    if (dup) {
      const e = new Error(`A milestone payment request already exists for one or more of these members (${dup.requestRef}).`);
      e.status = 409; e.existing = dup; throw e;
    }
  }

  // Find the sitting President BEFORE creating anything, so a missing officer can't leave an orphan request.
  const presidentEmail = await getOfficerEmail('president', PRESIDENT_FALLBACK);

  const pr = await PaymentRequest.create({
    requestedBy:    admin._id,
    requesterName:  admin.fullname,
    requesterEmail: admin.email,
    requesterRole:  admin.role || 'Admin',
    purpose, amount,
    amountInWords:    toWords(Number(amount)),
    beneficiaryName, beneficiaryBank, beneficiaryAccount,
    additionalDetails: additionalDetails || '',
    isMilestone:      !!isMilestone,
    milestoneMembers: isMilestone ? (milestoneMembers || []) : [],
    milestoneKeys:    keys,
    autoGenerated,
    status: 'PENDING',
  });

  await resend.emails.send({
    from:    'EMRAN Payment System <noreply@emran.center>',
    to:      [presidentEmail],
    subject: `[Action Required] Payment Request ${pr.requestRef}`,
    html: emailWrapper(`
      <p>Dear Mr. President,</p>
      <p>${autoGenerated
        ? 'A milestone birthday is 4 days away. A payment request has been <strong>automatically generated</strong> and requires your approval.'
        : 'A new payment request requires your approval.'}</p>
      ${requestTable(pr)}
      <div style="text-align:center;margin:24px 0;">
        ${actionButton('Review & Approve / Decline', `${ADMIN_URL}/payments/review/${pr._id}`, '#001F5B')}
      </div>
      <p style="font-size:12px;color:#888;">Clicking takes you to the Admin Portal. If you approve, an OTP will be sent for verification.</p>
    `),
  });

  await resend.emails.send({
    from:    'EMRAN Payment System <noreply@emran.center>',
    to:      [admin.email],
    subject: `Payment Request Submitted — ${pr.requestRef}`,
    html: emailWrapper(`<p>Dear ${admin.fullname},</p><p>${autoGenerated ? 'A milestone payment request was automatically generated under your name and' : 'Your payment request has been submitted and'} is awaiting Presidential approval.</p>${requestTable(pr)}`),
  });

  // Information-only notice to every EXCO member (anyone holding a position) EXCEPT the President,
  // who already received the approval email above. Never blocks or fails the request.
  try {
    await notifyExco(pr, { autoGenerated, presidentEmail, requesterEmail: admin.email });
  } catch (err) {
    console.error('[Payment] EXCO notice failed (request still created):', err.message);
  }

  return pr;
};

const submitRequest = asyncHandler(async (req, res) => {
  const admin = await Admin.findById(req.params.adminId);
  if (!admin) { res.status(404); throw new Error('Admin not found'); }

  try {
    const pr = await createPaymentRequest(admin, req.body);
    res.status(201).json({ success: true, message: 'Payment request submitted', paymentRequest: pr });
  } catch (err) {
    if (err.status) { res.status(err.status); }
    throw err;
  }
});

/* ════════════════════════════════════════════════════════════════════════════
   2. PRESIDENT ACTION
   PUT /mobilcreatepayment/:id/president-action
   Body: { action, note, adminId, otp }
════════════════════════════════════════════════════════════════════════════ */
const presidentAction = asyncHandler(async (req, res) => {
  const { action, note, adminId, otp } = req.body;
  if (!['APPROVED', 'DECLINED'].includes(action)) { res.status(400); throw new Error('Invalid action'); }

  const pr = await PaymentRequest.findById(req.params.id);
  if (!pr) { res.status(404); throw new Error('Payment request not found'); }
  if (pr.status !== 'PENDING') { res.status(400); throw new Error('Not awaiting presidential action'); }

  // Look the Secretary up first, so a missing officer can't leave the request half-processed.
  const secretaryEmail = action === 'APPROVED' ? await getOfficerEmail('secretary', SECRETARY_FALLBACK) : null;

  if (action === 'APPROVED') {
    if (!otp) { res.status(400); throw new Error('OTP required to approve'); }
    if (pr.presidentOtp !== otp) { res.status(401); throw new Error('Invalid OTP'); }
    if (new Date() > pr.presidentOtpExpires) { res.status(401); throw new Error('OTP expired'); }
    pr.presidentOtp        = '';
    pr.presidentOtpExpires = null;
  }

  pr.presidentAction = { action, note: note || '', timestamp: new Date(), adminId };
  pr.status = action === 'APPROVED' ? 'PRESIDENT_APPROVED' : 'PRESIDENT_DECLINED';
  await pr.save();

  if (action === 'DECLINED') {
    await resend.emails.send({
      from: 'EMRAN Payment System <noreply@emran.center>',
      to:   [pr.requesterEmail],
      subject: `Payment Request Declined — ${pr.requestRef}`,
      html: emailWrapper(`<p>Dear ${pr.requesterName},</p><p>Your request <strong>${pr.requestRef}</strong> was declined by the President.</p>${note ? `<p><strong>Reason:</strong> ${note}</p>` : ''}`),
    });
    return res.json({ success: true, message: 'Request declined', paymentRequest: pr });
  }

  await resend.emails.send({
    from:    'EMRAN Payment System <noreply@emran.center>',
    to:      [secretaryEmail],
    cc:      [ANNUITANTS_EMAIL],
    subject: `[Cold-Eye Review] Payment ${pr.requestRef}`,
    html: emailWrapper(`
      <p>Dear General Secretary,</p>
      <p>The President has approved the following payment. Please conduct your cold-eye review.</p>
      ${requestTable(pr)}
      <p><strong>President's Note:</strong> ${note || 'None'}</p>
      <div style="text-align:center;margin:24px 0;">
        ${actionButton('Review & Validate', `${ADMIN_URL}/payments/secretary-review/${pr._id}`, '#001F5B')}
      </div>
    `),
  });

  res.json({ success: true, message: 'Approved — forwarded to Secretary', paymentRequest: pr });
});

/* ════════════════════════════════════════════════════════════════════════════
   3. SECRETARY ACTION
   PUT /mobilcreatepayment/:id/secretary-action
   Body: { action, note, adminId, otp }
════════════════════════════════════════════════════════════════════════════ */
const secretaryAction = asyncHandler(async (req, res) => {
  const { action, note, adminId, otp } = req.body;
  if (!['APPROVED', 'DECLINED'].includes(action)) { res.status(400); throw new Error('Invalid action'); }

  const pr = await PaymentRequest.findById(req.params.id);
  if (!pr) { res.status(404); throw new Error('Payment request not found'); }
  if (pr.status !== 'PRESIDENT_APPROVED') { res.status(400); throw new Error('Not awaiting secretary review'); }

  // Look the Treasurer up first (same reason as above).
  const treasurerEmail = action === 'APPROVED' ? await getOfficerEmail('treasurer', TREASURER_FALLBACK) : null;

  if (action === 'APPROVED') {
    if (!otp) { res.status(400); throw new Error('OTP required to validate'); }
    if (pr.secretaryOtp !== otp) { res.status(401); throw new Error('Invalid OTP'); }
    if (new Date() > pr.secretaryOtpExpires) { res.status(401); throw new Error('OTP expired'); }
    pr.secretaryOtp        = '';
    pr.secretaryOtpExpires = null;
  }

  pr.secretaryAction = { action, note: note || '', timestamp: new Date(), adminId };
  pr.status = action === 'APPROVED' ? 'SECRETARY_APPROVED' : 'SECRETARY_DECLINED';
  await pr.save();

  if (action === 'DECLINED') {
    const presidentCc = await getOfficerEmailSafe('president', PRESIDENT_FALLBACK);
    await resend.emails.send({
      from: 'EMRAN Payment System <noreply@emran.center>',
      to:   [pr.requesterEmail],
      cc:   presidentCc ? [presidentCc] : [],
      subject: `Payment Declined at Review Stage — ${pr.requestRef}`,
      html: emailWrapper(`<p>Dear ${pr.requesterName},</p><p>Your request <strong>${pr.requestRef}</strong> was declined by the General Secretary.</p>${note ? `<p><strong>Reason:</strong> ${note}</p>` : ''}`),
    });
    return res.json({ success: true, message: 'Declined by Secretary', paymentRequest: pr });
  }

  // FIX: use a different variable name to avoid duplicate 'otp' declaration
  const treasurerOtpCode = generateOtpCode();
  pr.otp        = treasurerOtpCode;
  pr.otpExpires = new Date(Date.now() + 30 * 60 * 1000);
  pr.status     = 'TREASURER_PROCESSING';
  await pr.save();

  // OTP to Treasurer
  await resend.emails.send({
    from:    'EMRAN Security <noreply@emran.center>',
    to:      [ANNUITANTS_EMAIL],
    subject: `OTP — Process Payment ${pr.requestRef}`,
    html: emailWrapper(`
      <p>Dear Treasurer,</p>
      <p>Your one-time code for payment <strong>${pr.requestRef}</strong>:</p>
      <div style="text-align:center;margin:24px 0;">
        <span style="font-size:48px;font-weight:bold;letter-spacing:10px;color:#001F5B;">${treasurerOtpCode}</span>
      </div>
      <p style="color:#888;font-size:13px;">Expires in 30 minutes. Do not share.</p>
    `),
  });

  // Payment instruction email to Treasurer — shows summary only, letter comes after Treasurer confirms
  await resend.emails.send({
    from:    'EMRAN Payment System <noreply@emran.center>',
    to:      [treasurerEmail],
    
    subject: `[Payment Instruction] ${pr.requestRef} — N${Number(pr.amount).toLocaleString()}`,
    html: emailWrapper(`
      <p>Dear Treasurer,</p>
      <p>This payment has been approved by the President and validated by the General Secretary. ${
        isBankPending(pr)
          ? 'The beneficiary\'s bank details are still <strong>to be confirmed</strong> — enter them on the confirmation page before releasing the instruction.'
          : `Please process through <strong>${getBankProfile(pr.beneficiaryBank, pr.amount).label}</strong>.`
      }</p>
      ${requestTable(pr)}
      <div style="text-align:center;margin:24px 0;">
        ${actionButton('Process & Confirm Payment', `${ADMIN_URL}/treasureraction/${pr._id}`, '#001F5B')}
      </div>
      <p style="font-size:12px;color:#888;">Enter your OTP (sent separately) to confirm. The official bank payment instruction letter will be sent upon your confirmation.</p>
    `),
  });

  res.json({ success: true, message: 'Validated — OTP and payment letter sent to Treasurer', paymentRequest: pr });
});

/* ════════════════════════════════════════════════════════════════════════════
   4. TREASURER ACTION
   PUT /mobilcreatepayment/:id/treasurer-action
   Body: { otp, bankRef, note, adminId }
════════════════════════════════════════════════════════════════════════════ */
const treasurerAction = asyncHandler(async (req, res) => {
  const { otp, bankRef, note, adminId } = req.body;  // beneficiaryBank / beneficiaryAccount optional (see below)

  const pr = await PaymentRequest.findById(req.params.id);
  if (!pr) { res.status(404); throw new Error('Payment request not found'); }
  if (pr.status !== 'TREASURER_PROCESSING') { res.status(400); throw new Error('Not in Treasurer processing stage'); }
  if (pr.otp !== otp) { res.status(401); throw new Error('Invalid OTP'); }
  if (new Date() > pr.otpExpires) { res.status(401); throw new Error('OTP expired'); }

  // Milestone requests created automatically may still lack the beneficiary's bank details.
  // The Treasurer supplies them here; the bank decides which desk receives the instruction.
  if (isBankPending(pr)) {
    const bank = (req.body.beneficiaryBank || '').trim();
    const acct = (req.body.beneficiaryAccount || '').trim();
    if (!bank || !acct) {
      res.status(400);
      throw new Error("Beneficiary bank name and account number are still to be confirmed. Please enter them before confirming.");
    }
    pr.beneficiaryBank    = bank;
    pr.beneficiaryAccount = acct;
  }

  // ── Bank routing: UBA / United Bank of Africa -> UBA account & UBA desk; anything else -> Zenith ──
  const bankProfile = getBankProfile(pr.beneficiaryBank, pr.amount);   // UBA beneficiary -> UBA; Zenith beneficiary -> Zenith; other banks: above N100,000 -> UBA, else Zenith

  const treasurer     = await Admin.findById(adminId);
  const paymentLetter = generatePaymentLetter(pr, bankProfile); // HTML version saved to log

  // Generate the PDF attachment
  let pdfBuffer = null;
  try {
    pdfBuffer = await generatePaymentPDF(pr, bankProfile);
  } catch (pdfErr) {
    console.error('[PDF] Failed to generate payment letter PDF:', pdfErr.message);
  }

  pr.treasurerAction = { action: 'COMPLETED', note: note || '', timestamp: new Date(), adminId, bankRef: bankRef || '' };
  pr.otp        = '';
  pr.otpExpires = null;
  pr.status     = 'COMPLETED';
  await pr.save();

  const log = await FinancialLog.create({
    paymentRequestId:   pr._id,
    requestRef:         pr.requestRef,
    amount:             pr.amount,
    amountInWords:      pr.amountInWords,
    purpose:            pr.purpose,
    beneficiaryName:    pr.beneficiaryName,
    beneficiaryBank:    pr.beneficiaryBank,
    beneficiaryAccount: pr.beneficiaryAccount,
    requestedBy:        pr.requesterName,
    approvedBy:         'EMRAN President',
    reviewedBy:         'General Secretary',
    executedBy:         treasurer ? treasurer.fullname : 'Treasurer',
    bankRef:            bankRef || '',
    executedAt:         new Date(),
    status:             'COMPLETED',
    notes:              note || '',
    paymentLetter,
  });

  // Completion notification to all parties (officer copies are looked up; a missing one never blocks the payment)
  const presidentCopy = await getOfficerEmailSafe('president', PRESIDENT_FALLBACK);
  const treasurerCopy = await getOfficerEmailSafe('treasurer', TREASURER_FALLBACK);
  await resend.emails.send({
    from:    'EMRAN Payment System <noreply@emran.center>',
    to:      [pr.requesterEmail],
    cc:      [presidentCopy, treasurerCopy].filter(Boolean),
    subject: `Payment Completed — ${pr.requestRef}`,
    html: emailWrapper(`
      <p>Dear ${pr.requesterName},</p>
      <p>Your payment request <strong>${pr.requestRef}</strong> has been completed.</p>
      ${requestTable(pr)}
      ${bankRef ? `<p><strong>Bank Reference:</strong> ${bankRef}</p>` : ''}
      <p>This transaction has been recorded in the EMRAN Financial Log.</p>
    `),
  });

  // Official payment instruction letter (PDF) -> the bank desk chosen above.
  //   UBA    : Nneoma Chikere (to), Pius Jerome (cc)
  //   Zenith : Falomo Roundabout branch (to), Ogochukwu Okoyeuzu (cc)
  //   (addresses live in Utils/bankRouting.js)
  //   Rule (Utils/bankRouting.js): UBA/Zenith beneficiaries stay with their own bank; other banks above N100,000 -> UBA, else Zenith.
  // The Treasurer is always copied for EMRAN records.
  // Sent from the registered annuitants Gmail via the Gmail API (Utils/bankMailer.js) so the bank accepts it. Never throws.
  const letterEmailPayload = {
    to:      bankProfile.to,
    cc:      [...bankProfile.cc, treasurerCopy].filter(Boolean),
    subject: `Payment Instruction — ${pr.requestRef} — N${Number(pr.amount).toLocaleString()}`,
    html: emailWrapper(`
      <p>Dear Sir/Ma,</p>
      <p>Please find attached our payment instruction for <strong>${pr.requestRef}</strong>.</p>
      <p><strong>Amount:</strong> N${Number(pr.amount).toLocaleString()} (${pr.amountInWords})</p>
      <p><strong>Debit Account:</strong> ${bankProfile.fullName} — ${bankProfile.debitAccount}</p>
      <p><strong>Beneficiary:</strong> ${pr.beneficiaryName} — ${pr.beneficiaryBank} — ${pr.beneficiaryAccount}</p>
      <p>The signed payment instruction letter is attached as a PDF.</p>
    `),
  };

  // Attach the PDF if generated successfully
  if (pdfBuffer) {
    letterEmailPayload.attachments = [{
      filename:    `Payment_Instruction_${pr.requestRef}.pdf`,
      content:     pdfBuffer,
      contentType: 'application/pdf',
    }];
  }

  const bankMail = await sendBankInstruction(letterEmailPayload);
  if (!bankMail.ok) {
    console.error(`[BANK MAIL] ${pr.requestRef}: instruction NOT delivered to bank — resend manually. Reason: ${bankMail.error}`);
  }

  res.json({ success: true, message: 'Payment completed and financial log created', paymentRequest: pr, financialLog: log, bankEmailSent: bankMail.ok });
});

/* ════════════════════════════════════════════════════════════════════════════
   5. RESEND TREASURER OTP
   POST /mobilcreatepayment/:id/resend-otp
════════════════════════════════════════════════════════════════════════════ */
const resendOtp = asyncHandler(async (req, res) => {
  const pr = await PaymentRequest.findById(req.params.id);
  if (!pr) { res.status(404); throw new Error('Not found'); }

  const code    = generateOtpCode();
  pr.otp        = code;
  pr.otpExpires = new Date(Date.now() + 30 * 60 * 1000);
  await pr.save();

  await resend.emails.send({
    from:    'EMRAN Security <noreply@emran.center>',
    to:      [ANNUITANTS_EMAIL],   // every OTP goes to the EMRAN annuitants mailbox, never to an officer directly
    subject: `New OTP — Payment ${pr.requestRef}`,
    html: emailWrapper(`
      <div style="text-align:center;margin:24px 0;">
        <span style="font-size:48px;font-weight:bold;letter-spacing:10px;color:#001F5B;">${code}</span>
      </div>
      <p style="color:#888;font-size:13px;text-align:center;">Expires in 30 minutes.</p>
    `),
  });

  res.json({ success: true, message: 'New OTP sent' });
});

/* ════════════════════════════════════════════════════════════════════════════
   6. GET ALL REQUESTS
════════════════════════════════════════════════════════════════════════════ */
const getAllRequests = asyncHandler(async (req, res) => {
  const requests = await PaymentRequest.find().sort({ createdAt: -1 })
    .populate('requestedBy', 'fullname email role');
  res.json({ success: true, count: requests.length, requests });
});

/* ════════════════════════════════════════════════════════════════════════════
   7. GET SINGLE REQUEST
════════════════════════════════════════════════════════════════════════════ */
const getRequest = asyncHandler(async (req, res) => {
  const pr = await PaymentRequest.findById(req.params.id)
    .populate('requestedBy', 'fullname email role');
  if (!pr) { res.status(404); throw new Error('Not found'); }
  res.json({ success: true, paymentRequest: pr });
});

/* ════════════════════════════════════════════════════════════════════════════
   8. GET FINANCIAL LOG
════════════════════════════════════════════════════════════════════════════ */
const getFinancialLog = asyncHandler(async (req, res) => {
  const logs = await FinancialLog.find().sort({ executedAt: -1 });
  res.json({ success: true, count: logs.length, logs });
});

/* ════════════════════════════════════════════════════════════════════════════
   EXCO PREVIEW (read-only check)
   GET /mobilcreatepayment/exco-preview
   Shows who the system sees as President / Secretary / Treasurer and who would receive the EXCO notice.
   Names and positions only — no emails or phone numbers.
════════════════════════════════════════════════════════════════════════════ */
const getExcoPreview = asyncHandler(async (req, res) => {
  const holders = await getPositionHolders();
  const find = (kind) => holders.find((u) => isEmail(u.email) && matchesOffice(u.position, kind));
  const pick = (u) => (u ? { fullname: u.fullname, surname: u.surname || '', position: u.position } : null);

  res.json({
    success: true,
    count:            holders.length,
    willBeNotified:   holders.filter((u) => isEmail(u.email)).length,
    president:        pick(find('president')),
    secretary:        pick(find('secretary')),
    treasurer:        pick(find('treasurer')),
    members: holders.map((u) => ({
      fullname: u.fullname, surname: u.surname || '', position: u.position, role: u.role,
      hasValidEmail: isEmail(u.email),
    })),
  });
});

module.exports = {
  requestPresidentOtp,
  requestSecretaryOtp,
  submitRequest,
  createPaymentRequest,
  presidentAction,
  secretaryAction,
  treasurerAction,
  resendOtp,
  getAllRequests,
  getRequest,
  getFinancialLog,
  getExcoPreview,
};
