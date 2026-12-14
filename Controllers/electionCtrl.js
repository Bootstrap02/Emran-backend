// Controllers/fortuneElectionCtrl.js
const mongoose     = require('mongoose');
const asyncHandler = require('express-async-handler');
const Election     = require('../Models/electionModel');
const User         = require('../Models/fortuneUsersModel');
const AdminActivityLog = require('../Models/adminActivityLogModel');

// Same best-effort logging helper used in fortuneAdminCtrl.js — kept as an
// inline copy here (rather than importing from that file) since it just
// reads off `req`, matching how the rest of the codebase already does it.
async function logAdminActivityEntry({ req, title, details, targetUser, targetUserName }) {
  try {
    const adminId = req?.body?.adminId || req?.params?.adminId || req?.query?.adminId || req?.headers['x-admin-id'] || null;
    const adminName = req?.body?.adminName || req?.body?.fullname || '';
    await AdminActivityLog.create({ admin: adminId, adminName, title, details, targetUser: targetUser || null, targetUserName: targetUserName || '' });
  } catch (err) {
    console.error('AdminActivityLog write failed:', err.message || err);
  }
}

/* ══════════════════════════ AUTO-START HELPER ═════════════════════════════
   There's no cron job running on the server, so an election's status is
   never re-checked on its own. This helper is called every time an
   election is READ (list, single, or active-lookup) — if it's still
   'upcoming' but its startDate has already passed, it flips to 'active'
   and saves right then. This means the very next time anyone (admin or
   member) loads a page that fetches elections, any overdue election
   self-corrects — no scheduler needed.                                    */
const autoStartIfDue = async (election) => {
  if (election && election.status === 'upcoming' && election.startDate <= new Date()) {
    election.status = 'active';
    await election.save();
  }
  return election;
};

/* ════════════════════════════ ADMIN ACTIONS ═══════════════════════════════ */

// POST /mobilcreateelection/create
// Body: { title, description, startDate, positions: [{ title, candidates: [{ fullName, photo, manifesto }] }] }
const createElection = asyncHandler(async (req, res) => {
  const { title, description, startDate, positions, adminId } = req.body;

  if (!title || !startDate || !positions?.length) {
    res.status(400);
    throw new Error('title, startDate, and at least one position are required');
  }

  const election = await Election.create({
    title,
    description: description || '',
    startDate: new Date(startDate),
    positions,
    status: new Date(startDate) <= new Date() ? 'active' : 'upcoming',
    createdBy: adminId || null,
  });

  // Log creation (best-effort)
  logAdminActivityEntry({ req, title: 'createElection', details: `Created election "${election.title}" with ${positions.length} position(s) (${election._id})` }).catch(() => {});

  res.status(201).json({ success: true, message: 'Election created successfully', election });
});

// GET /mobilcreateelection/all
const getAllElections = asyncHandler(async (req, res) => {
  let elections = await Election.find().select('-votes').sort({ createdAt: -1 });
  elections = await Promise.all(elections.map(autoStartIfDue));
  res.json({ success: true, elections });
});

// GET /mobilcreateelection/:id
const getElection = asyncHandler(async (req, res) => {
  let election = await Election.findById(req.params.id).select('-votes');
  if (!election) { res.status(404); throw new Error('Election not found'); }
  election = await autoStartIfDue(election);
  res.json({ success: true, election });
});

// PUT /mobilcreateelection/:id/start
// Manual override so an admin can open voting before the scheduled time,
// or as a backup if they don't want to wait for the auto-start check.
const startElection = asyncHandler(async (req, res) => {
  const election = await Election.findById(req.params.id);
  if (!election) { res.status(404); throw new Error('Election not found'); }
  if (election.status !== 'upcoming') {
    res.status(400);
    throw new Error('Only an upcoming election can be started');
  }
  election.status = 'active';
  await election.save();

  // Log manual start (best-effort)
  logAdminActivityEntry({ req, title: 'startElection', details: `Manually started election "${election.title}" (${election._id})` }).catch(() => {});

  res.json({ success: true, message: 'Election started', election });
});

// PUT /mobilcreateelection/:id/update
const updateElection = asyncHandler(async (req, res) => {
  const election = await Election.findById(req.params.id);
  if (!election) { res.status(404); throw new Error('Election not found'); }
  if (election.status === 'ended' || election.status === 'results_declared') {
    res.status(400);
    throw new Error('Cannot update an election that has ended');
  }

  const { title, description, startDate, endDate, positions } = req.body;
  if (title)       election.title       = title;
  if (description) election.description = description;
  if (startDate)   election.startDate   = new Date(startDate);
  if (endDate)      election.endDate     = new Date(endDate);
  if (positions)   election.positions   = positions;

  const updated = await election.save();

  // Log update (best-effort)
  logAdminActivityEntry({ req, title: 'updateElection', details: `Updated election "${updated.title}" (${updated._id})` }).catch(() => {});

  res.json({ success: true, message: 'Election updated', election: updated });
});

// PUT /mobilcreateelection/:id/end
const endElection = asyncHandler(async (req, res) => {
  const election = await Election.findById(req.params.id);
  if (!election) { res.status(404); throw new Error('Election not found'); }
  election.status  = 'ended';
  election.endDate = new Date();
  await election.save();

  // Log ending (best-effort)
  logAdminActivityEntry({ req, title: 'endElection', details: `Ended election "${election.title}" (${election._id})` }).catch(() => {});

  res.json({ success: true, message: 'Election ended', election });
});

// PUT /mobilcreateelection/:id/declare-results
// Tallies votes, identifies winner per position, promotes winners' profile
// position field, sets status to 'results_declared'
const declareResults = asyncHandler(async (req, res) => {
  const election = await Election.findById(req.params.id);
  if (!election) { res.status(404); throw new Error('Election not found'); }
  if (election.status !== 'ended') {
    res.status(400);
    throw new Error('Election must be ended before declaring results');
  }

  // Build winner summary
  const results = election.positions.map(pos => {
    const sorted = [...pos.candidates].sort((a, b) => b.voteCount - a.voteCount);
    const winner = sorted[0];
    return {
      position: pos.title,
      winner:   winner ? winner.fullName : 'No candidates',
      votes:    winner ? winner.voteCount : 0,
      winnerUserId: winner ? winner.userId : null,
      standings: sorted.map(c => ({ name: c.fullName, votes: c.voteCount })),
    };
  });

  // Promote each winner's profile — only for candidates linked to a real
  // EMRAN member (userId set). Candidates typed in manually without a
  // linked account are skipped since there's no user record to update.
  const promotions = [];
  for (const r of results) {
    if (r.winnerUserId) {
      try {
        const updatedUser = await User.findByIdAndUpdate(
          r.winnerUserId,
          { position: r.position },
          { new: true }
        );
        if (updatedUser) {
          promotions.push({ userId: r.winnerUserId, name: updatedUser.fullname, position: r.position });
        }
      } catch (err) {
        console.error('Failed to promote winner to position:', r.position, err.message);
      }
    }
  }

  election.status = 'results_declared';
  election.winner = results.map(r => `${r.position}: ${r.winner} (${r.votes} votes)`).join(' | ');
  await election.save();

  // Log results declaration — includes winner promotions in the details
  // (best-effort). Each promotion also gets its own log entry with the
  // affected member as targetUser, since that maps to your existing
  // targetUser/targetUserName fields designed for user-affecting actions.
  logAdminActivityEntry({ req, title: 'declareResults', details: `Declared results for "${election.title}": ${election.winner}` }).catch(() => {});
  for (const p of promotions) {
    logAdminActivityEntry({ req, title: 'declareResults:promotion', details: `${p.name} promoted to "${p.position}" following election "${election.title}"`, targetUser: p.userId, targetUserName: p.name }).catch(() => {});
  }

  res.json({ success: true, message: 'Results declared', election, results, promotions });
});

// PUT /mobilcreateelection/:id/nullify
// Resets an election back to a clean slate: clears all vote counts, voters,
// winner text, and moves status back to 'upcoming'. Positions/candidates
// are kept intact so the admin doesn't have to re-enter them.
const nullifyElection = asyncHandler(async (req, res) => {
  const election = await Election.findById(req.params.id);
  if (!election) { res.status(404); throw new Error('Election not found'); }

  election.positions.forEach(pos => {
    pos.candidates.forEach(c => { c.voteCount = 0; });
  });
  election.voters = [];
  election.votes = [];
  election.winner = '';
  election.status = 'upcoming';
  election.endDate = null;

  await election.save();

  // Log nullification (best-effort)
  logAdminActivityEntry({ req, title: 'nullifyElection', details: `Nullified/reset election "${election.title}" (${election._id})` }).catch(() => {});

  res.json({ success: true, message: 'Election nullified and reset', election });
});

// DELETE /mobilcreateelection/:id
const deleteElection = asyncHandler(async (req, res) => {
  const election = await Election.findByIdAndDelete(req.params.id);
  if (!election) { res.status(404); throw new Error('Election not found'); }

  // Log deletion (best-effort)
  logAdminActivityEntry({ req, title: 'deleteElection', details: `Deleted election "${election.title}" (${req.params.id})` }).catch(() => {});

  res.json({ success: true, message: 'Election deleted' });
});

// POST /mobilcreateelection/:id/position
const addPosition = asyncHandler(async (req, res) => {
  const { title, candidates } = req.body;
  if (!title) { res.status(400); throw new Error('Position title is required'); }

  const election = await Election.findById(req.params.id);
  if (!election) { res.status(404); throw new Error('Election not found'); }

  election.positions.push({ title, candidates: candidates || [] });
  await election.save();

  // Log addition (best-effort)
  logAdminActivityEntry({ req, title: 'addPosition', details: `Added position "${title}" to "${election.title}" (${election._id})` }).catch(() => {});

  res.json({ success: true, message: 'Position added', election });
});

// POST /mobilcreateelection/:id/position/:positionId/candidate
const addCandidate = asyncHandler(async (req, res) => {
  const { fullName, photo, manifesto, userId } = req.body;
  if (!fullName) { res.status(400); throw new Error('Candidate fullName is required'); }

  const election = await Election.findById(req.params.id);
  if (!election) { res.status(404); throw new Error('Election not found'); }

  const position = election.positions.id(req.params.positionId);
  if (!position) { res.status(404); throw new Error('Position not found'); }

  position.candidates.push({ fullName, photo: photo || '', manifesto: manifesto || '', userId: userId || null });
  await election.save();

  // Log addition (best-effort)
  logAdminActivityEntry({ req, title: 'addCandidate', details: `Added candidate "${fullName}" to "${position.title}" in "${election.title}" (${election._id})`, targetUser: userId || null, targetUserName: userId ? fullName : '' }).catch(() => {});

  res.json({ success: true, message: 'Candidate added', election });
});

/* ══════════════════════════ MEMBER (USER) ACTIONS ════════════════════════ */

// GET /mobilcreateelection/active
const getActiveElection = asyncHandler(async (req, res) => {
  let election = await Election.findOne({ status: 'active' }).select('-votes').sort({ startDate: -1 });
  if (!election) election = await Election.findOne({ status: 'upcoming' }).select('-votes').sort({ startDate: 1 });
  if (!election) election = await Election.findOne({ status: { $in: ['ended', 'results_declared'] } }).select('-votes').sort({ updatedAt: -1 });

  if (!election) return res.json({ success: true, election: null, message: 'No elections at this time' });

  // If the upcoming election we picked is actually already due, flip it
  // live so the member immediately sees it as votable rather than a
  // preview-only "Upcoming" screen.
  election = await autoStartIfDue(election);
  res.json({ success: true, election });
});

// POST /mobilcreateelection/:id/vote
// A member votes ONCE PER POSITION. Voting for one position closes only that position for them;
// the other positions of the same election stay open until they have voted there too.
const ID_RE = /^[a-f\d]{24}$/i;
const sameId = (a, b) => String(a) === String(b);

const castVote = asyncHandler(async (req, res) => {
  const { userId, positionId, candidateId } = req.body;

  if (!userId || !positionId || !candidateId) {
    res.status(400);
    throw new Error('userId, positionId, and candidateId are required');
  }
  if (![userId, positionId, candidateId].every(v => ID_RE.test(String(v)))) {
    res.status(400);
    throw new Error('Invalid vote details');
  }

  const election = await Election.findById(req.params.id);
  if (!election) { res.status(404); throw new Error('Election not found'); }
  if (election.status !== 'active') {
    res.status(400);
    throw new Error('This election is not currently active');
  }

  const myVotes = (election.votes || []).filter(v => sameId(v.userId, userId));
  const inVoters = election.voters.some(v => sameId(v, userId));

  // Votes cast BEFORE per-position tracking existed: we only know "this member voted once", not where.
  // Keep them locked out of this election (no double voting). To let them vote on the remaining
  // positions, an admin can use "Nullify" on that election to reset it.
  if (inVoters && myVotes.length === 0) {
    return res.status(400).json({ success: false, message: 'You have already voted in this election', alreadyVoted: true, legacyLock: true });
  }

  const position = election.positions.id(positionId);
  if (!position) { res.status(404); throw new Error('Position not found'); }
  const candidate = position.candidates.id(candidateId);
  if (!candidate) { res.status(404); throw new Error('Candidate not found'); }

  if (myVotes.some(v => sameId(v.positionId, positionId))) {
    return res.status(400).json({ success: false, message: `You have already voted for ${position.title}`, alreadyVoted: true, positionId: String(positionId) });
  }

  // ONE atomic MongoDB command that does all three things together or none of them:
  //   1) adds +1 to the chosen candidate's tally,
  //   2) records "this member voted in this position",
  //   3) adds the member to the election's voters list.
  // The filter ALSO re-checks the position and candidate ids at the exact array indexes we are about to increment, and
  // refuses if this member already has a vote recorded for this position. So:
  //   - a double-click / two quick requests can never count twice, and
  //   - the vote can never be "recorded but not counted": if anything does not line up, NOTHING is written and the
  //     member gets an error (never a silent half-vote).
  const pi = election.positions.findIndex(p => sameId(p._id, positionId));
  const ci = position.candidates.findIndex(c => sameId(c._id, candidateId));
  const uid = new mongoose.Types.ObjectId(String(userId));
  const pid = new mongoose.Types.ObjectId(String(positionId));
  const cid = new mongoose.Types.ObjectId(String(candidateId));
  const tallyPath = `positions.${pi}.candidates.${ci}.voteCount`;
  const result = await Election.updateOne(
    {
      _id: election._id,
      status: 'active',
      [`positions.${pi}._id`]: pid,
      [`positions.${pi}.candidates.${ci}._id`]: cid,
      votes: { $not: { $elemMatch: { userId: uid, positionId: pid } } },
    },
    {
      $inc:      { [tallyPath]: 1 },
      $push:     { votes: { userId: uid, positionId: pid, candidateId: cid } },
      $addToSet: { voters: uid },
    }
  );

  if (!result || result.modifiedCount !== 1) {
    // Someone else's request won the race (e.g. double-click), the election closed a moment ago, or an admin edited the positions.
    const fresh = await Election.findById(election._id).select('status votes');
    if (fresh && fresh.status === 'active' && (fresh.votes || []).some(v => sameId(v.userId, userId) && sameId(v.positionId, positionId))) {
      return res.status(400).json({ success: false, message: `You have already voted for ${position.title}`, alreadyVoted: true, positionId: String(positionId) });
    }
    res.status(409);
    throw new Error('Your vote could not be recorded. Please try again.');
  }

  // Note: voting is a member action, not an admin one, so it's intentionally
  // NOT written to AdminActivityLog (that log is admin-actions-only).
  res.json({ success: true, message: `Vote cast for ${candidate.fullName}`, voteCount: (candidate.voteCount || 0) + 1, positionId: String(positionId) });
});

// GET /mobilcreateelection/:id/results
const getResults = asyncHandler(async (req, res) => {
  const election = await Election.findById(req.params.id).select('-votes');   // never expose who voted in which position
  if (!election) { res.status(404); throw new Error('Election not found'); }
  if (election.status !== 'results_declared') {
    return res.status(400).json({ success: false, message: 'Results have not been declared yet' });
  }

  const results = election.positions.map(pos => ({
    position: pos.title,
    standings: [...pos.candidates]
      .sort((a, b) => b.voteCount - a.voteCount)
      .map(c => ({ name: c.fullName, photo: c.photo, votes: c.voteCount })),
  }));

  res.json({ success: true, election, results });
});

// GET /mobilcreateelection/:id/has-voted/:userId
// `hasVoted`       = voted in at least one position (same meaning as before)
// `votedPositions` = ids of the positions this member has voted in (those close for them; the rest stay open)
const checkHasVoted = asyncHandler(async (req, res) => {
  const election = await Election.findById(req.params.id);
  if (!election) { res.status(404); throw new Error('Election not found'); }
  const userId = req.params.userId;
  const hasVoted = election.voters.some(v => sameId(v, userId));
  const myVotes = (election.votes || []).filter(v => sameId(v.userId, userId));
  const legacyLock = hasVoted && myVotes.length === 0;   // voted before per-position tracking: locked out of every position
  const positionIds = election.positions.map(p => String(p._id));
  const votedPositions = legacyLock
    ? positionIds
    : [...new Set(myVotes.map(v => String(v.positionId)))].filter(id => positionIds.includes(id));
  res.json({ success: true, hasVoted, votedPositions, legacyLock });
});

module.exports = {
  createElection, getAllElections, getElection, updateElection,
  startElection, endElection, declareResults, nullifyElection, deleteElection,
  addPosition, addCandidate,
  getActiveElection, castVote, getResults, checkHasVoted,
};

