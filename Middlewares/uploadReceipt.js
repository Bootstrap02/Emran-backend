// Middlewares/uploadReceipt.js
// Accepts ONE payment receipt — an image (JPG/PNG/WEBP) or a PDF — in the multipart field "receipt".
//
// Why this is separate from uploadImages.js:
//   * uploadImages.js is images-only, forces .jpeg and shrinks everything to 300x300 — fine for avatars,
//     but it would make a receipt unreadable, and it cannot take PDFs.
//   * Receipts are kept in memory (no temp files on the server) and sent straight to Cloudinary.
//
// The receipt is OPTIONAL at this layer: if the member only typed the 6-digit code, no file is sent and
// the request carries on. The controller decides that "at least one of code / receipt" is required.
//
// On success it sets   req.receipt = { buffer, kind: 'image' | 'pdf', mimetype, bytes }
// On a bad file it replies 400 with a plain-English message.

const multer = require('multer');
const sharp = require('sharp');

const MAX_BYTES = 5 * 1024 * 1024;           // 5 MB
const MAX_IMAGE_SIDE = 2000;                 // px — plenty to read a bank receipt, far smaller than a raw phone photo

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1, fields: 10 },
});

// The browser-supplied mimetype can be faked, so the real type is decided from the file's first bytes.
const sniff = (buf) => {
  if (!buf || buf.length < 12) return null;
  if (buf.slice(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image';                                        // JPEG
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image';       // PNG
  if (buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return 'image'; // WEBP
  return null;
};

const BAD_TYPE = 'That file type is not allowed. Please upload a JPG, PNG, WEBP image or a PDF.';

const receiptUpload = (req, res, next) => {
  upload.single('receipt')(req, res, async (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ message: 'That file is too large. Please upload a receipt smaller than 5MB.' });
      if (err.code === 'LIMIT_UNEXPECTED_FILE') return res.status(400).json({ message: 'Please upload one receipt file only.' });
      console.error('Receipt upload error:', err.message || err);
      return res.status(400).json({ message: 'The receipt could not be read. Please try again.' });
    }

    if (!req.file) return next();            // no file sent — the member is using the 6-digit code instead

    const kind = sniff(req.file.buffer);
    if (!kind) return res.status(400).json({ message: BAD_TYPE });

    try {
      let buffer = req.file.buffer;
      if (kind === 'image') {
        // Straighten phone photos (EXIF rotation), cap the size, re-encode as JPEG. This also strips location metadata.
        buffer = await sharp(buffer)
          .rotate()
          .resize({ width: MAX_IMAGE_SIDE, height: MAX_IMAGE_SIDE, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 85 })
          .toBuffer();
      }
      req.receipt = { buffer, kind, mimetype: kind === 'pdf' ? 'application/pdf' : 'image/jpeg', bytes: buffer.length };
      next();
    } catch (e) {
      console.error('Receipt processing error:', e.message || e);
      return res.status(400).json({ message: 'That image looks damaged and could not be processed. Please try another photo or a PDF.' });
    }
  });
};

module.exports = { receiptUpload, sniff, MAX_BYTES };
