// Utils/dateOnly.js
// Date-only values (date of birth, date of retirement, due dates) are stored at UTC midnight and
// must be read/written in UTC, so the calendar day never shifts with the viewer's time zone.
//   '2000-01-20'            -> 2000-01-20T00:00:00.000Z
//   '2000-01-20T23:00:00Z'  -> 2000-01-20T00:00:00.000Z   (only the calendar part is used)
const parseDateOnly = (v) => {
  if (!v) return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
  if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
};
module.exports = { parseDateOnly };
