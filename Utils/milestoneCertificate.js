// Utils/milestoneCertificate.js
// Generates the "Certificate of Milestone Age Celebration" PDF (US Letter, landscape 792 x 612)
// that is attached to the milestone birthday email. Layout matches the approved sample.
//
//   generateMilestoneCertificate({ fullname, age, birthdayDate, imageUrl }) -> Promise<Buffer>
//
// Photo rules: the member's photo is used if it can be downloaded and converted;
// otherwise the EMRAN logo (assets/emran_logo.png) is shown inside the gold circle.

const PDFDocument = require('pdfkit');
const axios       = require('axios');
const path        = require('path');
const fs          = require('fs');
const { SECRETARY_SIG_B64 } = require('./signatures');

let sharp = null;
try { sharp = require('sharp'); } catch (e) { /* photo conversion simply falls back to the logo */ }

const NAVY = '#001F5B';
const GOLD = '#C9A227';
const RED  = '#E30613';
const GREY = '#6b7280';

const LOGO_PATH = path.join(__dirname, '..', 'assets', 'emran_logo.png');

const ordinal = (n) => {
  const j = n % 10, k = n % 100;
  if (j === 1 && k !== 11) return `${n}st`;
  if (j === 2 && k !== 12) return `${n}nd`;
  if (j === 3 && k !== 13) return `${n}rd`;
  return `${n}th`;
};

const formatCelebrated = (d) => {
  const date = new Date(d);
  const month = date.toLocaleDateString('en-GB', { month: 'long' });
  return `${ordinal(date.getDate())} ${month} ${date.getFullYear()}`;
};

// Member photo can be: 'https://...' | ['https://...'] | [{ url: 'https://...' }]
const pickPhotoUrl = (image) => {
  const first = Array.isArray(image) ? image[0] : image;
  if (!first) return '';
  if (typeof first === 'string') return first;
  return first.url || first.secure_url || '';
};

const toBuffer = async (src) => {
  if (!src) return null;
  if (src.startsWith('data:')) return Buffer.from(src.split(',')[1], 'base64');
  const res = await axios.get(src, { responseType: 'arraybuffer', timeout: 10000, maxContentLength: 8 * 1024 * 1024 });
  return Buffer.from(res.data);
};

// Download the photo and convert it to a square PNG (PDFKit only reads JPEG/PNG). null on any failure.
const loadPhoto = async (imageField) => {
  try {
    const url = pickPhotoUrl(imageField);
    if (!url || !sharp) return null;
    const raw = await toBuffer(url);
    if (!raw) return null;
    return await sharp(raw).rotate().resize(400, 400, { fit: 'cover', position: 'attention' }).png().toBuffer();
  } catch (err) {
    console.error('[Certificate] Photo unavailable, using EMRAN logo:', err.message);
    return null;
  }
};

const generateMilestoneCertificate = async ({ fullname, age, birthdayDate, imageUrl }) => {
  const [photoBuf, sigBuf] = await Promise.all([
    loadPhoto(imageUrl),
    toBuffer(SECRETARY_SIG_B64).catch(() => null),
  ]);
  const logoBuf = fs.existsSync(LOGO_PATH) ? fs.readFileSync(LOGO_PATH) : null;

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: [792, 612], margin: 0 });
    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end',  () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const W = 792, H = 612, cx = W / 2;

    // ── Frame ────────────────────────────────────────────────────────────────
    doc.rect(20, 20, W - 40, H - 40).lineWidth(1.5).stroke(NAVY);
    doc.rect(21, 21, W - 42, 78).fill(NAVY);                    // header band
    doc.rect(29, 99, 1.5, H - 99 - 54).fill(GOLD);              // gold side rules
    doc.rect(W - 30.5, 99, 1.5, H - 99 - 54).fill(GOLD);
    doc.rect(21, H - 54, W - 42, 33).fill('#f3f4f6');           // footer band

    // ── Header: round logo + names ──────────────────────────────────────────
    if (logoBuf) {
      doc.save();
      doc.circle(62, 60, 31).clip();
      doc.image(logoBuf, 31, 29, { width: 62, height: 62 });
      doc.restore();
      doc.circle(62, 60, 31).lineWidth(1.5).stroke(RED);
    }
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(14)
       .text('EXXONMOBIL RETIREES ASSOCIATION OF NIGERIA', 0, 38, { width: W, align: 'center' });
    doc.fillColor(GOLD).font('Helvetica-Bold').fontSize(14)
       .text('E M R A N', 0, 58, { width: W, align: 'center' });

    // ── Title ───────────────────────────────────────────────────────────────
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(22)
       .text('Certificate of Milestone Age Celebration', 0, 108, { width: W, align: 'center' });
    doc.moveTo(cx - 108, 144).lineTo(cx + 108, 144).lineWidth(2).stroke(RED);

    // ── Photo / logo circle ─────────────────────────────────────────────────
    const pr = 40, py = 196;                                   // radius, centre-y
    const img = photoBuf || logoBuf;
    doc.circle(cx, py, pr).fill('#e5e7eb');
    if (img) {
      doc.save();
      doc.circle(cx, py, pr - 1).clip();
      doc.image(img, cx - pr, py - pr, { width: pr * 2, height: pr * 2 }); // both sources are square
      doc.restore();
    }
    doc.circle(cx, py, pr).lineWidth(3).stroke(GOLD);

    // ── Body ────────────────────────────────────────────────────────────────
    doc.fillColor(GREY).font('Helvetica').fontSize(10)
       .text('This certificate is proudly presented to', 0, 246, { width: W, align: 'center' });

    // shrink long names so they stay on one line
    const name = String(fullname || '').toUpperCase();
    let nameSize = 26;
    doc.font('Helvetica-Bold');
    while (nameSize > 14 && doc.fontSize(nameSize).widthOfString(name) > W - 160) nameSize -= 1;
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(nameSize)
       .text(name, 0, 262, { width: W, align: 'center' });
    doc.moveTo(cx - 180, 300).lineTo(cx + 180, 300).lineWidth(0.6).stroke('#d1d5db');

    doc.fillColor('#111827').font('Helvetica').fontSize(10)
       .text('in joyful recognition of reaching the remarkable milestone age of', 0, 336, { width: W, align: 'center' });
    doc.fillColor(GOLD).font('Helvetica-Bold').fontSize(24)
       .text(`${age} YEARS`, 0, 352, { width: W, align: 'center' });
    doc.fillColor(GREY).font('Helvetica-Oblique').fontSize(9.5)
       .text(`Celebrated on ${formatCelebrated(birthdayDate)}`, 0, 384, { width: W, align: 'center' });

    doc.fillColor('#111827').font('Helvetica').fontSize(9.5)
       .text('May this new milestone be marked with continued good health, wisdom, and joy —', 0, 406, { width: W, align: 'center' })
       .text('on behalf of the entire EMRAN family, congratulations!', 0, 419, { width: W, align: 'center' });

    // ── Signature ───────────────────────────────────────────────────────────
    if (sigBuf) doc.image(sigBuf, cx - 55, 434, { fit: [110, 34], align: 'center' });
    doc.moveTo(cx - 110, 470).lineTo(cx + 110, 470).lineWidth(0.8).stroke('#000000');
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(10)
       .text('EMRAN General Secretary', 0, 476, { width: W, align: 'center' });
    doc.fillColor(GREY).font('Helvetica').fontSize(8.5)
       .text('For: EMRAN Administration', 0, 490, { width: W, align: 'center' });

    // ── Footer ──────────────────────────────────────────────────────────────
    doc.fillColor(GREY).font('Helvetica').fontSize(8)
       .text('EMRAN  •  emran.center  •  Milestone Age Celebration Policy (Ratified May 2026)', 0, H - 41, { width: W, align: 'center' });

    doc.end();
  });
};

module.exports = { generateMilestoneCertificate };
