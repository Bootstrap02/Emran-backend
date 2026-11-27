
const express = require('express');
const router = express.Router();
const products = require('../Middlewares/uploadImages.js');
const {uploadNewseventImage} = require('../Controllers/fortuneNewsEventsCtrl.js');
const cloudinary = require('../Utils/cloudinary');

router.put('/:id',
  (req, res, next) => {
    console.log('HIT newsevents image route:', req.originalUrl, req.headers['content-type']);
    next();
  },
  (req, res, next) => {
    products.uploadPhotos.array('images', 4)(req, res, (err) => {
      if (err) {
        console.error('MULTER ERROR:', err);
        return res.status(400).json({ message: 'Multer error', error: err.message || err });
      }
      next();
    });
  },
  products.productResizePhotos,
  uploadNewseventImage
);

module.exports = router;
