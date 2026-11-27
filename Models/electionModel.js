
// Models/fortuneElectionModel.js
const mongoose = require('mongoose');

const candidateSchema = new mongoose.Schema({
  fullName:   { type: String, required: true, trim: true },
  userId:     { type: mongoose.Schema.Types.ObjectId, ref: 'RetireeUser', default: null },
  photo:      { type: String, default: '' },
  manifesto:  { type: String, default: '' },
  voteCount:  { type: Number, default: 0 },
}, { timestamps: true });

const positionSchema = new mongoose.Schema({
  title:      { type: String, required: true, trim: true },
  candidates: [candidateSchema],
});

const electionSchema = new mongoose.Schema({
  title:       { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  startDate:   { type: Date, required: true },
  endDate:     { type: Date, default: null },
  status:      {
    type: String,
    enum: ['upcoming', 'active', 'ended', 'results_declared'],
    default: 'upcoming',
  },
  positions:   [positionSchema],
  // Array of user IDs who have already voted — prevents double-voting
  voters:      [{ type: mongoose.Schema.Types.ObjectId, ref: 'RetireeUser' }],
  winner:      { type: String, default: '' },
  createdBy:   { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
}, { timestamps: true });

module.exports = mongoose.model('Election', electionSchema);
