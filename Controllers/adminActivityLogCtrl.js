
const asyncHandler = require('express-async-handler');
const mongoose = require('mongoose');
const AdminActivityLog = require('../Models/adminActivityLogModel');

const MAX_LIMIT = 5000;

// Builds the createdAt range shared by getLogs and getLogAdmins
const buildDateFilter = ({ year, month, startDate, endDate }) => {
  if (startDate || endDate) {
    const start = startDate ? new Date(startDate) : new Date(0);
    const end = endDate ? new Date(endDate) : new Date();
    const endExclusive = new Date(end);
    endExclusive.setDate(endExclusive.getDate() + 1); // endDate is inclusive
    return { $gte: start, $lt: endExclusive };
  }
  if (year && month) {
    const y = Number(year), m = Number(month) - 1;
    return { $gte: new Date(y, m, 1), $lt: new Date(y, m + 1, 1) };
  }
  if (year) {
    const y = Number(year);
    return { $gte: new Date(y, 0, 1), $lt: new Date(y + 1, 0, 1) };
  }
  return null;
};

// GET /adminactivitylogs
//   ?all=true                      -> logs of EVERY admin (ignores adminId), newest first
//   ?adminId=<id>                  -> logs of one admin
//   ?startDate=2026-06-01&endDate=2026-07-02 | ?year=2026&month=6
//   ?title=approve                 -> action title contains text (case-insensitive)
//   ?limit=100&page=1              (limit is capped at 5000)
const getLogs = asyncHandler(async (req, res) => {
  const { adminId, all, title, limit = 100, page = 1 } = req.query;
  const query = {};

  if (all !== 'true' && adminId && mongoose.Types.ObjectId.isValid(adminId)) {
    query.admin = adminId;
  }
  if (title) query.title = { $regex: String(title).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };

  const dateFilter = buildDateFilter(req.query);
  if (dateFilter) query.createdAt = dateFilter;

  const lim = Math.min(Math.max(Number(limit) || 100, 1), MAX_LIMIT);
  const pg = Math.max(Number(page) || 1, 1);

  const [logs, count] = await Promise.all([
    AdminActivityLog.find(query).sort({ createdAt: -1 }).skip((pg - 1) * lim).limit(lim).lean(),
    AdminActivityLog.countDocuments(query),
  ]);

  res.json({
    success: true,
    count,
    page: pg,
    limit: lim,
    totalPages: Math.ceil(count / lim) || 1,
    scope: query.admin ? 'single-admin' : 'all-admins',
    logs,
  });
});

// GET /adminactivitylogs/admins
// One row per admin that has ever logged an action: id, latest known name, log count, last activity.
const getLogAdmins = asyncHandler(async (req, res) => {
  const match = {};
  const dateFilter = buildDateFilter(req.query);
  if (dateFilter) match.createdAt = dateFilter;

  const admins = await AdminActivityLog.aggregate([
    { $match: match },
    { $sort: { createdAt: -1 } },
    {
      $group: {
        _id: '$admin',
        adminName: { $first: '$adminName' },
        totalLogs: { $sum: 1 },
        lastActivity: { $first: '$createdAt' },
      },
    },
    { $sort: { lastActivity: -1 } },
  ]);

  res.json({
    success: true,
    count: admins.length,
    admins: admins.map(a => ({
      id: a._id,
      name: a.adminName || '',
      totalLogs: a.totalLogs,
      lastActivity: a.lastActivity,
    })),
  });
});

module.exports = { getLogs, getLogAdmins };
