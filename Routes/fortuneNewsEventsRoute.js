// routes/newsEventRoutes.js (for fortuneNewsEventCtrl)
const express = require('express');
const router = express.Router();
const {
  createNewsevent,
  uploadNewseventImage,
  getNewsevents,
  getNewsevent,
  deleteNewsevent,
  updateNewsevent,
} = require('../Controllers/fortuneNewsEventsCtrl.js');
const products = require('../Middlewares/uploadImages.js');

// Public endpoints
router.get('/', getNewsevents); // Get all news events
router.get('/:id', getNewsevent); // Get single news event

// Admin endpoints
router.post('/:id', createNewsevent); // Create news event
router.put('/:id', updateNewsevent); // Update news event
router.delete('/:id', deleteNewsevent); // Delete news event

// Image management endpoint
// router.put('/image/:id', products.uploadPhotos.array('images', 4), products.productResizePhotos, uploadNewseventImage); // Upload/images (max 4)

module.exports = router;


