// models/candidateModel.js
const mongoose = require('mongoose');

const fortuneCandidatesSchema = new mongoose.Schema({
  // optional reference to a registered user who is the candidate
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'RetireeUser', required: false },

  office: {
    type: String, // e.g. "President", "Secretary"
    required: true,
  },

  fullName: {
    type: String,
    required: true,
  },

  image: [{ type: String }],

  manifesto: String,

  // list of user ids who voted for this candidate
  votes: [
    {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RetireeUser',
    }
  ],

  // cached count for quick reads
  votesCount: {
    type: Number,
    default: 0,
  }

}, { timestamps: true });

module.exports = mongoose.model('Fortunecandidates', fortuneCandidatesSchema);