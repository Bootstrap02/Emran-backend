

// Utils/generatePaymentPDF.js
// Generates the EMRAN UBA payment instruction letter as a PDF Buffer
// Matches the exact design of your uncle's official letter:
//   - Letterhead image at top (Pegasus + EMRAN title)
//   - Clean body text with proper formatting
//   - Real signature images above typed names
//   - Board of Trustees footer at bottom
//
// Dependencies: pdfkit (add to package.json: "pdfkit": "^0.15.0")
// Signature & letterhead images hosted on Cloudinary

const PDFDocument = require('pdfkit');
const https       = require('https');
const http        = require('http');
const { TREASURER_SIG_B64, SECRETARY_SIG_B64 } = require('./signatures');
const { getBankProfile, letterBankName } = require('./bankRouting');

// Cloudinary URLs — replace with your actual uploaded URLs
// Upload emran_letterhead.png and emran_footer.png to Cloudinary
// then set these env vars or hardcode the URLs
const LETTERHEAD_URL = process.env.EMRAN_LETTERHEAD_URL ||
  'https://res.cloudinary.com/dtthdh8tb/image/upload/v1789836818/emran_letterhead_atiwx2.png';
const FOOTER_URL     = process.env.EMRAN_FOOTER_URL ||
  'https://res.cloudinary.com/dtthdh8tb/image/upload/v1789836818/emran_footer_rzp6uy.png';

// Fetch image from URL or decode base64 data URI → Buffer
const toBuffer = (src) => new Promise((resolve, reject) => {
  if (!src) return reject(new Error('No image source'));
  if (src.startsWith('data:')) {
    return resolve(Buffer.from(src.split(',')[1], 'base64'));
  }
  const client = src.startsWith('https') ? https : http;
  client.get(src, (res) => {
    const chunks = [];
    res.on('data',  c => chunks.push(c));
    res.on('end',   () => resolve(Buffer.concat(chunks)));
    res.on('error', reject);
  }).on('error', reject);
});

/**
 * generatePaymentPDF(pr, profile)
 * @param {Object} pr      — PaymentRequest document from MongoDB
 * @param {Object} profile — bank desk from Utils/bankRouting (UBA or Zenith). Defaults from pr.beneficiaryBank.
 * @returns {Promise<Buffer>} — PDF as binary buffer, ready for email attachment
 *
 * The UBA letter is unchanged. The Zenith letter reuses the same letterhead, footer and
 * signatures — only the wording and the debit account differ (dummy until Zenith details arrive).
 */
const generatePaymentPDF = async (pr, profile) => {
  profile = profile || getBankProfile(pr.beneficiaryBank, pr.amount);
  // Fetch all images in parallel
  const [letterheadBuf, footerBuf, sig1Buf, sig2Buf] = await Promise.allSettled([
    toBuffer(LETTERHEAD_URL),
    toBuffer(FOOTER_URL),
    toBuffer(TREASURER_SIG_B64),
    toBuffer(SECRETARY_SIG_B64),
  ]).then(results => results.map(r => r.status === 'fulfilled' ? r.value : null));

  return new Promise((resolve, reject) => {
    const doc    = new PDFDocument({ margin: 0, size: 'A4' });
    const chunks = [];
    doc.on('data',  c => chunks.push(c));
    doc.on('end',   () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageW  = 595.28;
    const pageH  = 841.89;
    const margin = 57; // ~20mm
    const textW  = pageW - margin * 2;

    // ── LETTERHEAD ───────────────────────────────────────────────────────────
    if (letterheadBuf) {
      // Draw letterhead spanning full page width at top
      doc.image(letterheadBuf, 0, 0, { width: pageW });
    } else {
      // Fallback text letterhead if image fails
      doc.rect(0, 0, pageW, 80).fill('#001F5B');
      doc.fillColor('white').font('Helvetica-Bold').fontSize(18)
         .text('ExxonMobil Retirees Association Of Nigeria (EMRAN)', margin, 20, { width: textW, align: 'center' });
      doc.fillColor('#000');
    }

    // Start body content below letterhead (adjust Y based on letterhead height)
    const bodyStartY = letterheadBuf ? 105 : 90;
    doc.y = bodyStartY;

    // ── DATE ─────────────────────────────────────────────────────────────────
    const date = new Date().toLocaleDateString('en-US', {
      month: 'long', day: 'numeric', year: 'numeric',
    });
    doc.fillColor('#000').font('Helvetica').fontSize(11)
       .text(date, margin, doc.y, { width: textW });
    doc.moveDown(1.2);

    // ── SALUTATION ────────────────────────────────────────────────────────────
    doc.text('Dear Sir/Ma,', { width: textW });
    doc.moveDown(1);

    // ── SUBJECT ───────────────────────────────────────────────────────────────
    doc.font('Helvetica-Bold').fontSize(13)
       .text('TRANSFER INSTRUCTIONS', { width: textW });
    doc.moveDown(0.8);

    // ── BODY — amount on one clean line ───────────────────────────────────────
    doc.font('Helvetica').fontSize(11);
    const amountLine = `Please take this as our instruction to pay the sum N ${Number(pr.amount).toLocaleString()}.00 (${pr.amountInWords})`;
    doc.text(amountLine, { width: textW });
    doc.moveDown(0.8);
    doc.text('to the account details below and debit our Account number ', {
      continued: true, width: textW,
    });
    doc.font('Helvetica-Bold').text(profile.debitAccount, { continued: true });
    doc.font('Helvetica').text(' accordingly:');
    doc.moveDown(1);

    // ── BENEFICIARY BLOCK (indented, bold) ────────────────────────────────────
    const blockX = margin + 30;
    const blockW = textW - 30;
    doc.font('Helvetica-Bold').fontSize(11);
    doc.text(`Beneficiary: ${pr.beneficiaryName}`,         blockX, doc.y, { width: blockW });
    doc.moveDown(0.35);
    doc.text(`Account Number: ${pr.beneficiaryAccount}`,  blockX, doc.y, { width: blockW });
    doc.moveDown(0.35);
    doc.text(`Bank: ${letterBankName(pr, profile)}`, blockX, doc.y, { width: blockW });
    doc.moveDown(0.35);
    doc.text(`TRANSACTION NARRATION: ${pr.purpose}`,      blockX, doc.y, { width: blockW });
    doc.moveDown(1.5);

    // ── SIGN-OFF ──────────────────────────────────────────────────────────────
    doc.font('Helvetica').fontSize(11)
       .text('Yours faithfully,', margin, doc.y, { width: textW });
    doc.moveDown(0.4);
    doc.font('Helvetica-Bold')
       .text('For: EXXONMOBIL RETIREES ASSOCIATION (EMRAN)', { width: textW });
    doc.moveDown(2.2);

    // ── SIGNATURES ────────────────────────────────────────────────────────────
    const sigY    = doc.y;
    const leftX   = margin;
    const rightX  = pageW / 2 + 10;
    const sigW    = 160;
    const sigH    = 52;

    if (sig1Buf) {
      doc.image(sig1Buf, leftX, sigY, { width: sigW, height: sigH });
    }
    if (sig2Buf) {
      doc.image(sig2Buf, rightX, sigY, { width: sigW, height: sigH });
    }

    const lineY = sigY + sigH + 3;
    doc.moveTo(leftX,  lineY).lineTo(leftX  + 180, lineY).lineWidth(0.5).stroke();
    doc.moveTo(rightX, lineY).lineTo(rightX + 180, lineY).lineWidth(0.5).stroke();

    const nameY = lineY + 5;
    doc.font('Helvetica').fontSize(10).fillColor('#000');
    doc.text('Mr. Fortunatus Udegbue', leftX,  nameY, { width: 180 });
    doc.text('Mr. Jafaru Mohammed',    rightX, nameY, { width: 180 });

    const titleY = nameY + 13;
    doc.text('Treasurer, EMRAN',      leftX,  titleY, { width: 180 });
    doc.text('Gen Secretary, EMRAN',  rightX, titleY, { width: 180 });

    // ── FOOTER (Board of Trustees) ────────────────────────────────────────────
    if (footerBuf) {
      // Place footer near bottom of page
      const footerY = pageH - 85;
      doc.image(footerBuf, 0, footerY, { width: pageW });
    }

    doc.end();
  });
};

module.exports = { generatePaymentPDF };

