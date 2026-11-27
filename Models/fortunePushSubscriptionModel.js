// Models/pushSubscriptionModel.js
const mongoose = require('mongoose');

const pushSubscriptionSchema = new mongoose.Schema({
  endpoint: { type: String, required: true, unique: true },
  subscription: { type: Object, required: true }, // full PushSubscription JSON from browser
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  updatedAt: { type: Date, default: Date.now },
}, { timestamps: true });

module.exports = mongoose.model('PushSubscription', pushSubscriptionSchema);


