
// Utils/officers.js
// Finds EMRAN officers (President, Secretary, Treasurer) and the wider EXCO from the member
// records, using the free-text `position` field on each user — so when new officers are elected
// (see electionCtrl.declareResults, which writes the winner's position) no code change or
// redeploy is needed.
//
// EXCO = every member whose `position` is filled in (President, Gen. Secretary, Treasurer, PRO...).
// Hard-coded / env-var emails are only a LAST-RESORT fallback for the three named officers.

const User = require('../Models/fortuneUsersModel');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isEmail = (e) => EMAIL_RE.test(String(e || '').trim());

// "Immediate Past President" -> ['immediate','past','president']
const tokens = (s) =>
  String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);

// Values that mean "no real position"
const PLACEHOLDERS = new Set(['none', 'na', 'nil', 'null', 'member', 'nill', 'no']);
const hasRealPosition = (p) => {
  const t = tokens(p);
  if (!t.length) return false;
  return !(t.length === 1 && PLACEHOLDERS.has(t[0]));
};

// What each officer is called, plus words that mean it is a DIFFERENT office
// (e.g. "Vice President", "Assistant Secretary", "Financial Secretary").
const OFFICES = {
  president: { label: 'President',         word: 'president', not: ['vice', 'past', 'former', 'ex', 'immediate', 'deputy', 'assistant', 'asst'] },
  secretary: { label: 'General Secretary', word: 'secretary', not: ['vice', 'assistant', 'asst', 'deputy', 'financial', 'fin', 'past', 'former', 'ex'] },
  treasurer: { label: 'Treasurer',         word: 'treasurer', not: ['vice', 'assistant', 'asst', 'deputy', 'past', 'former', 'ex'] },
};

// Secretary is matched STRICTLY: only "Secretary" / "General Secretary" / "Gen. Secretary" / "Hon. Secretary".
// Any other qualifier (Publicity Secretary, Financial Sec/Treasurer, Welfare Secretary...) is a different office.
const SECRETARY_EXTRA_OK = new Set(['general', 'gen', 'hon', 'honorary', 'the', 'emran']);

const matchesOffice = (position, kind) => {
  const t = tokens(position);
  if (kind === 'secretary') {
    const named = t.includes('secretary') || (t.includes('sec') && (t.includes('gen') || t.includes('general')));
    return named && t.every((w) => w === 'secretary' || w === 'sec' || SECRETARY_EXTRA_OK.has(w));
  }
  const o = OFFICES[kind];
  return t.includes(o.word) && !t.some((w) => o.not.includes(w));
};

// Everyone who holds a position (not deceased), whether or not they have a usable email.
const getPositionHolders = async () => {
  const users = await User.find({
    position: { $exists: true, $ne: '' },
    role:     { $ne: 'deceased' },
  })
    .select('fullname surname email position role updatedAt')
    .sort({ updatedAt: -1 })
    .lean();
  return users.filter((u) => hasRealPosition(u.position));
};

// Everyone who holds a position AND can actually be emailed.
const getExcoMembers = async () => (await getPositionHolders()).filter((u) => isEmail(u.email));

// The member currently holding the given office, or null.
const findOfficer = async (kind) => {
  const matches = (await getExcoMembers()).filter((u) => matchesOffice(u.position, kind));
  if (matches.length > 1) {
    console.warn(`[Officers] ${matches.length} members match "${OFFICES[kind].label}" ` +
      `(${matches.map((m) => m.email).join(', ')}) — using the most recently updated: ${matches[0].email}`);
  }
  return matches[0] || null;
};

// Email of an officer. Search first; then the optional env-var fallback; otherwise throw a clear error.
const getOfficerEmail = async (kind, envFallback) => {
  const officer = await findOfficer(kind);
  if (officer) return String(officer.email).trim();

  if (isEmail(envFallback)) {
    console.warn(`[Officers] No member has the position "${OFFICES[kind].label}" — falling back to the ${kind.toUpperCase()}_EMAIL env var.`);
    return String(envFallback).trim();
  }
  const e = new Error(
    `No member is registered as ${OFFICES[kind].label}. In the admin site, edit that member and set Position to "${OFFICES[kind].label}" ` +
    `(or set the ${kind.toUpperCase()}_EMAIL environment variable).`
  );
  e.status = 500;
  throw e;
};

// Same, but never throws — for copy-lines (cc) where a missing officer must not break the payment.
const getOfficerEmailSafe = async (kind, envFallback) => {
  try { return await getOfficerEmail(kind, envFallback); }
  catch (err) { console.warn('[Officers]', err.message); return null; }
};

// EXCO addresses for a notice: everyone with a position, minus the emails in `exclude`.
const getExcoRecipients = async (exclude = []) => {
  const skip = new Set(exclude.filter(Boolean).map((e) => String(e).trim().toLowerCase()));
  const seen = new Set();
  const out = [];
  for (const u of await getExcoMembers()) {
    const email = String(u.email).trim().toLowerCase();
    if (skip.has(email) || seen.has(email)) continue;
    seen.add(email);
    out.push({ email, fullname: u.fullname, position: u.position });
  }
  return out;
};

module.exports = { getPositionHolders, isEmail, getExcoMembers, findOfficer, getOfficerEmail, getOfficerEmailSafe, getExcoRecipients, matchesOffice, hasRealPosition };
