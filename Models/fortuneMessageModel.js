// models/messageModel.js
const mongoose = require('mongoose');

const fortuneMessageSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
  },
  userName: {
    type: String,
  },
  admin: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
  },
  adminName: {
    type: String,
  },
  createdBy: {
    type: String,
  },
 
  content: {
    type: String,
    required: [true, 'Message content is required'],
    trim: true,
  },
 
  isReadByUser: {
    type: Boolean,
    default: false
  },
  isReadByAdmin: {
    type: Boolean,
    default: false

  },
}, {
  timestamps: true,
});

module.exports = mongoose.model('FortuneMessage', fortuneMessageSchema);