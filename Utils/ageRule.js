// Utils/ageRule.js
// EMRAN rule: a member cannot retire before 45, so a date of birth that makes someone
// younger than 45 today is never valid. Age is calculated exactly (day-level), in UTC,
// matching how date-only values are stored (see Utils/dateOnly.js).
const MIN_MEMBER_AGE = 45;
const MIN_AGE_MESSAGE = `Date of birth is not valid: an EMRAN member must be at least ${MIN_MEMBER_AGE} years old.`;

// Latest allowed date of birth: today minus 45 years. Born on or before this day = 45 or older.
const latestAllowedDob = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear() - MIN_MEMBER_AGE, now.getUTCMonth(), now.getUTCDate()));

// true when the date makes the person younger than 45 (or is in the future)
const isUnderMinAge = (dob, now = new Date()) => {
  if (!dob) return false;                       // empty is allowed; the rule only judges a real date
  const d = dob instanceof Date ? dob : new Date(dob);
  if (isNaN(d.getTime())) return false;
  return d.getTime() > latestAllowedDob(now).getTime();
};

module.exports = { MIN_MEMBER_AGE, MIN_AGE_MESSAGE, latestAllowedDob, isUnderMinAge };
