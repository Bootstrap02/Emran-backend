// models/notificationModel.js
const mongoose = require('mongoose');

const fortuneNotificationSchema = new mongoose.Schema({
  title: {
    type: String,
    required: [true, 'Notification title is required'],
    trim: true,
  },
  content: {
    type: String,
    required: [true, 'Notification content is required'],
    trim: true,
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    required: true,
  },
}, {
  timestamps: true,
});

module.exports = mongoose.model('FortuneNotification', fortuneNotificationSchema);