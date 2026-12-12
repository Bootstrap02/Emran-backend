

// Utils/bankRouting.js
// Decides which EMRAN account / bank desk handles a payment (President's rule, Nov 2026).
// Paying a beneficiary from the SAME bank avoids transaction fees, so:
//   1. Beneficiary bank is UBA     -> UBA desk,    whatever the amount
//   2. Beneficiary bank is Zenith  -> Zenith desk, whatever the amount
//   3. ANY other bank (incl. blank/unknown):
//        amount ABOVE N100,000     -> UBA desk
//        N100,000 or LESS (N1-N100,000) -> Zenith desk
//
// Payment OTPs are NOT affected by this file — they still go to the annuitants email.

const TBC = 'To be confirmed';

// Matches "UBA", "U.B.A", "uba plc", "UBA Bank", "United Bank of Africa", "United Bank for Africa"
// but NOT words that merely contain the letters (e.g. "Kuba Microfinance").
const isUbaBank = (bankName) => {
  if (!bankName) return false;
  const n = String(bankName)
    .toLowerCase()
    .replace(/\./g, '')            // U.B.A -> uba
    .replace(/[^a-z0-9]+/g, ' ')   // punctuation -> spaces
    .trim();
  if (/\buba\b/.test(n)) return true;
  if (/\bunited bank (of|for) africa\b/.test(n)) return true;
  return false;
};

// Matches "Zenith", "Zenith Bank", "Zenith Bank Plc" (and "zenithbank").
const isZenithBank = (bankName) => {
  if (!bankName) return false;
  const n = String(bankName).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return /\bzenith\b/.test(n) || /\bzenithbank\b/.test(n);
};

// True when the bank/account is still the auto-generated placeholder (milestone auto-requests)
const isBankPending = (pr) =>
  !pr?.beneficiaryBank || pr.beneficiaryBank === TBC ||
  !pr?.beneficiaryAccount || pr.beneficiaryAccount === TBC;

// For banks other than UBA and Zenith: amounts ABOVE this (naira) go through UBA, amounts up to and including it go through Zenith.
const UBA_AMOUNT_THRESHOLD = 100000;

const toNumber = (amount) => Number(String(amount ?? '').replace(/,/g, ''));
const isLargePayment = (amount) => toNumber(amount) > UBA_AMOUNT_THRESHOLD;   // strictly above N100,000; NaN/blank -> false

// Comma-separated list from an env var, or the given defaults when the var is unset/blank.
const listOr = (envValue, defaults) => {
  const list = String(envValue || '').split(',').map((e) => e.trim()).filter(Boolean);
  return list.length ? list : defaults;
};

// ── Bank desks ───────────────────────────────────────────────────────────────
// Real values come from env vars on Render; the fallbacks are the old/dummy values.
const UBA_PROFILE = {
  key:           'UBA',
  label:         'UBA',
  fullName:      'United Bank for Africa (UBA)',
  debitAccount:  process.env.UBA_ACCOUNT_NUMBER || '1028320811',
  // To: Nneoma Chikere  |  CC: Pius Jerome.
  // For a test send, set UBA_TO_EMAIL / UBA_CC_EMAIL on Render (comma-separated). The old UBA_EMAIL variable is no longer used.
  to:            listOr(process.env.UBA_TO_EMAIL, ['nneoma.chikere@ubagroup.com']),
  cc:            listOr(process.env.UBA_CC_EMAIL, ['pius.jerome@ubagroup.com']),
};

const ZENITH_PROFILE = {
  key:           'ZENITH',
  label:         'Zenith Bank',
  fullName:      'Zenith Bank Plc',
  // EMRAN's Zenith Bank account (from the approved Zenith payment instruction sample)
  debitAccount:  process.env.ZENITH_ACCOUNT_NUMBER || '1228727678',
  // To: Ogochukwu Okoyeuzu (was CC, now main)  |  CC: Falomo Roundabout branch (was main, now CC).
  // For a test send, set ZENITH_TO_EMAIL / ZENITH_CC_EMAIL on Render (comma-separated). The old ZENITH_EMAIL variable is no longer used.
  to:            listOr(process.env.ZENITH_TO_EMAIL, ['ogochukwu.okoyeuzu@zenithbank.com']),
  cc:            listOr(process.env.ZENITH_CC_EMAIL, ['ft.falomoroundabout204@zenithbank.com']),
};

const getBankProfile = (bankName, amount) => {
  if (isUbaBank(bankName))    return UBA_PROFILE;      // UBA beneficiaries are always paid from UBA
  if (isZenithBank(bankName)) return ZENITH_PROFILE;   // Zenith beneficiaries are always paid from Zenith
  return isLargePayment(amount) ? UBA_PROFILE : ZENITH_PROFILE;   // any other bank: above N100,000 -> UBA, else Zenith
};

// Bank name printed on the instruction letter. The UBA letter used to print "UBA" unconditionally, which is wrong now
// that payments to other banks above N100,000 also go through UBA — print the beneficiary's real bank in that case.
const letterBankName = (pr, profile) => {
  if (profile.key === 'UBA' && isUbaBank(pr.beneficiaryBank)) return 'UBA';
  return pr.beneficiaryBank || 'N/A';
};

module.exports = {
  isUbaBank, isZenithBank, isBankPending, isLargePayment, getBankProfile, letterBankName,
  UBA_PROFILE, ZENITH_PROFILE, UBA_AMOUNT_THRESHOLD, TBC,
};
