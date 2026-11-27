// Models/fortuneNewseventsModel.js
// Updated to support up to 4 images (images array) and a category field
const mongoose = require('mongoose');

const FortuneNewsEventsSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },
    body: {
      type: String,
      required: true,
    },
    // Category corresponds to template type from admin
    category: {
      type: String,
      enum: ['birthday', 'wedding', 'funeral', 'obituary', 'event', 'custom', 'general'],
      default: 'general',
    },
    
    // New: array of up to 4 image URLs
    images: [],
    
   
    eventDate: {
      type: Date,
      default: null,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
    },
  },
  { timestamps: true }
);



module.exports = mongoose.model('FortuneNewsEvent', FortuneNewsEventsSchema);
