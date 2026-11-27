// Models/financialLogModel.js
// Created ONLY when money actually moves — i.e. when Treasurer triggers UBA payment.
// Separate from PaymentRequest which tracks approvals.

const mongoose = require('mongoose');

const financialLogSchema = new mongoose.Schema({
  paymentRequestId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PaymentRequest',
    required: true,
  },
  requestRef:     { type: String, required: true }, // e.g. EMRAN-PAY-0001-2026

  // Transaction details
  amount:           { type: Number, required: true },
  amountInWords:    { type: String, default: '' },
  purpose:          { type: String, required: true },
  beneficiaryName:  { type: String, required: true },
  beneficiaryBank:  { type: String, required: true },
  beneficiaryAccount: { type: String, required: true },

  // Who was involved
  requestedBy:    { type: String, required: true }, // name
  approvedBy:     { type: String, required: true }, // President name
  reviewedBy:     { type: String, required: true }, // Secretary name
  executedBy:     { type: String, required: true }, // Treasurer name

  // Bank execution details
  bankRef:        { type: String, default: '' },
  receiptUrl:     { type: String, default: '' },
  executedAt:     { type: Date, required: true },

  // Final status — financial log is only created on COMPLETION
  status: {
    type: String,
    enum: ['COMPLETED', 'REVERSED'],
    default: 'COMPLETED',
  },

  notes: { type: String, default: '' },

}, { timestamps: true });

module.exports = mongoose.model('FinancialLog', financialLogSchema);
