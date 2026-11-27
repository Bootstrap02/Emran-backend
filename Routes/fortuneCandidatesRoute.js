// routes/voteRoutes.js
const express = require('express');
const router = express.Router();
const {
  castVote,
  castBulkVotes,
  getCandidates,
  getCandidateById,
  createCandidate,
  updateCandidate,
  deleteCandidate,
  getResults,
} = require('../Controllers/fortuneCandidatesCtrl');

// Public: list candidates
router.get('/', getCandidates);
// Public: get single candidate
router.get('/:id', getCandidateById);
// User: cast vote (req.params.id is voter id)
router.post('/:id/vote',  castVote);
// User: cast multiple votes in one request (candidateIds: [id1,id2,...])
router.post('/:id/votes', castBulkVotes);
// Public: results grouped by office
router.get('/results',  getResults);

// Admin: candidate CRUD
router.post('/admin/create',  createCandidate);
router.put('/admin/:id', updateCandidate);
router.delete('/admin/:id',  deleteCandidate);

module.exports = router;