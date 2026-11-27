
// Routes/electionRoute.js
const express = require('express');
const router = express.Router();
const {
  createElection, getAllElections, getElection, updateElection,
  startElection, endElection, declareResults, nullifyElection, deleteElection,
  addPosition, addCandidate,
  getActiveElection, castVote, getResults, checkHasVoted,
} = require('../Controllers/electionCtrl');

/* ── Admin actions ── */
router.post('/create', createElection);
router.get('/all', getAllElections);

/* ── Member actions (must come before /:id to avoid "active" being read as an id) ── */
router.get('/active', getActiveElection);

router.get('/:id', getElection);
router.put('/:id/update', updateElection);
router.put('/:id/start', startElection);
router.put('/:id/end', endElection);
router.put('/:id/declare-results', declareResults);
router.put('/:id/nullify', nullifyElection);
router.delete('/:id', deleteElection);

router.post('/:id/position', addPosition);
router.post('/:id/position/:positionId/candidate', addCandidate);

router.post('/:id/vote', castVote);
router.get('/:id/results', getResults);
router.get('/:id/has-voted/:userId', checkHasVoted);

module.exports = router;
