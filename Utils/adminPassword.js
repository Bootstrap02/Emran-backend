const bcrypt = require('bcrypt');

const isHashed = (value) => /^\$2[aby]\$\d{2}\$/.test(String(value || ''));
const hashPassword = (plain) => bcrypt.hash(plain, 12);

// Accepts hashed passwords, and the old plain-text ones until that admin next signs in.
const checkPassword = async (given, stored) => {
  if (typeof given !== 'string' || !stored) return false;
  return isHashed(stored) ? bcrypt.compare(given, stored) : given === stored;
};

module.exports = { isHashed, hashPassword, checkPassword };
