const mongoose = require('mongoose');

const fortuneNewsEventsTemplateSchema = new mongoose.Schema({
  templateType: {
    type: String,
    enum: ['birthday', 'funeral', 'wedding', 'anniversary', 'other'],
    required: [true, 'Template type is required'],
  },
  templateName: {
    type: String,
    required: [true, 'Template name is required'],
    trim: true,
  },
  templateDescription: {
    type: String,
    required: [true, 'Template description is required'],
    trim: true,
  },
  // Template content structure with placeholders
  contentTemplate: {
    greeting: {
      type: String,
      default: 'We celebrate ',
    },
    mainText: {
      type: String,
      required: true,
      // e.g., "the birthday of {personName} on {eventDate}"
      // e.g., "the wedding of {coupleNames} on {eventDate}"
    },
    closing: {
      type: String,
      default: 'Join us in celebrating this special moment!',
    },
  },
  // Fields required for this template
  requiredFields: [{
    fieldName: String,
    fieldType: String, // 'text', 'date', 'number'
    placeholder: String,
  }],
  // Number of images allowed
  maxImages: {
    type: Number,
    default: 5,
  },
  isActive: {
    type: Boolean,
    default: true,
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    required: true,
  },
}, {
  timestamps: true,
});

module.exports = mongoose.model('FortuneNewsEventsTemplate', fortuneNewsEventsTemplateSchema);
