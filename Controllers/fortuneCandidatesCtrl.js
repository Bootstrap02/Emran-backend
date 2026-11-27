// controllers/voteController.js
const asyncHandler = require('express-async-handler');
const Candidate = require('../Models/fortuneCandidatesModel');
const User = require('../Models/fortuneUsersModel');
const Election = require('../Models/electionModel');

// Cast a vote for a candidate by a user (id param is voter user id)
const castVote = asyncHandler(async (req, res) => {
  const { candidateId } = req.body;
  const { id } = req.params; // voter id

  const user = await User.findById(id);

  // 1️⃣ Check Financial Status
  if (!user || user.role !== 'member') {
    res.status(403);
    throw new Error('Only Financial Members can vote');
  }

  // 1.5️⃣ Ensure there's an ongoing election
  const currentElection = await Election.findOne({ status: 'ongoing' });
  if (!currentElection) {
    res.status(400);
    throw new Error('No active election at the moment');
  }

  const candidate = await Candidate.findById(candidateId);

  if (!candidate) {
    res.status(404);
    throw new Error('Candidate not found');
  }

  // 2️⃣ Check if user already voted in this office
  const alreadyVotedInOffice = await Candidate.findOne({
    office: candidate.office,
    votes: id,
  });

  if (alreadyVotedInOffice) {
    res.status(400);
    throw new Error('You have already voted for this office');
  }

  // 3️⃣ Add vote
  candidate.votes.push(id);
  candidate.votesCount = (candidate.votesCount || 0) + 1;
  await candidate.save();

  res.json({
    success: true,
    message: 'Vote recorded successfully',
    totalVotes: candidate.votesCount,
  });
});

const castBulkVotes = asyncHandler(async (req, res) => {
  const { candidateIds } = req.body; // expect array of candidateIds
  const { id } = req.params; // voter id

  const user = await User.findById(id);
  if (!user || user.role !== 'member') {
    res.status(403);
    throw new Error('Only Financial Members can vote');
  }

  const currentElection = await Election.findOne({ status: 'ongoing' });
  if (!currentElection) {
    res.status(400);
    throw new Error('No active election at the moment');
  }

  if (!Array.isArray(candidateIds)) {
    res.status(400);
    throw new Error('candidateIds must be an array');
  }

  const results = [];

  for (const candidateId of candidateIds) {
    try {
      const candidate = await Candidate.findById(candidateId);
      if (!candidate) {
        results.push({ candidateId, success: false, reason: 'Candidate not found' });
        continue;
      }

      // Prevent double-voting in the same office
      const alreadyVotedInOffice = await Candidate.findOne({ office: candidate.office, votes: id });
      if (alreadyVotedInOffice) {
        results.push({ candidateId, success: false, reason: 'Already voted in this office' });
        continue;
      }

      candidate.votes.push(id);
      candidate.votesCount = (candidate.votesCount || 0) + 1;
      await candidate.save();

      results.push({ candidateId, success: true, totalVotes: candidate.votesCount });
    } catch (err) {
      results.push({ candidateId, success: false, reason: err.message || 'Error' });
    }
  }

  res.json({ success: true, results });
});

const getCandidates = asyncHandler(async (req, res) => {
  const candidates = await Candidate.find().populate('user', 'fullname email');
  res.json(candidates);
});

const getCandidateById = asyncHandler(async (req, res) => {
  const candidate = await Candidate.findById(req.params.id).populate('user', 'fullname email');
  if (!candidate) {
    res.status(404);
    throw new Error('Candidate not found');
  }
  res.json(candidate);
});

const createCandidate = asyncHandler(async (req, res) => {
  const { office, fullName, photo, manifesto, user } = req.body;

  const candidate = await Candidate.create({
    office,
    fullName,
    image: photo ? [photo] : [],
    manifesto,
    user: user || null,
  });

  res.status(201).json(candidate);
});

const updateCandidate = asyncHandler(async (req, res) => {
  const candidate = await Candidate.findById(req.params.id);
  if (!candidate) {
    res.status(404);
    throw new Error('Candidate not found');
  }

  const { office, fullName, photo, manifesto, user } = req.body;
  if (office) candidate.office = office;
  if (fullName) candidate.fullName = fullName;
  if (manifesto) candidate.manifesto = manifesto;
  if (user !== undefined) candidate.user = user;
  if (photo) candidate.image = [photo];

  await candidate.save();
  res.json(candidate);
});

const deleteCandidate = asyncHandler(async (req, res) => {
  const candidate = await Candidate.findById(req.params.id);

  if (!candidate) {
    res.status(404);
    throw new Error('Candidate not found');
  }

  await candidate.deleteOne();

  res.json({ message: 'Candidate removed' });
});

const getResults = asyncHandler(async (req, res) => {
  const candidates = await Candidate.find();

  // Aggregate results grouped by office
  const grouped = {};
  candidates.forEach(c => {
    if (!grouped[c.office]) grouped[c.office] = [];
    grouped[c.office].push({
      candidateId: c._id,
      candidate: c.fullName,
      votes: c.votesCount || c.votes.length,
    });
  });

  res.json(grouped);
});

module.exports =  {
  castVote,
  castBulkVotes,
  getCandidates,
  getCandidateById,
  createCandidate,
  updateCandidate,
  deleteCandidate,
  getResults,
};