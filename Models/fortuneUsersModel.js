
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const crypto = require('crypto');

/**
 * Generic payment schema
 * Used for yearly dues AND registration
 */
const paymentSubSchema = new mongoose.Schema(
  {
    payment: {
      type: Boolean,
      default: false,
    },
    amount: {
      type: Number,
      default: 0,
    },
    dueDate: {
      type: Date,
    },
  },
  { timestamps: true }
);

const retireeUserSchema = new mongoose.Schema(
  {
    fullname: {
      type: String,
      required: true,
      trim: true,
    },
    surname: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    phone: {
      type: String,
      required: true,
    },

    password: {
      type: String,
      required: true,
      
    },

    address: {
      type: String,
    },

    position: {
      type: String,
    },

    messages: [{ type: mongoose.Schema.Types.ObjectId, ref: 'FortuneMessage', }],

    paymentToken: {
      type: String,
      default: '',
    },

    role: {
      type: String,
      default: 'prospect',
      enum: ['prospect', 'prospectiveMember', 'member', 'deceased', 'admin'],
    },

    image: [],

    dateOfBirth: {
      type: Date,
    },

    dateOfRetirement: {
      type: Date,
    },

    companyAtRetirement: {
      type: String,
      enum: ['MPN', 'EEPNL'],
    },

    locationOfRetirement: {
      type: String,
      enum: [
        'Lagos',
        'QIT/Eket',
        'Port Harcourt/Onne',
        'Bonny',
        'USA',
        'Europe',
        'Asia',
      ],
    },

    departmentOfRetirement: {
      type: String,
      default: '',
    },
    
spouse:{
   type:String,
   default:""
},

spousePhone:{
   type:String,
   default:""
}, 
    nextOfKin: {
      type: String,
      trim: true,
    },

    nextOfKinEmail: {
      type: String,
      lowercase: true,
      trim: true,
    },

    nextOfKinPhone: {
      type: String,
    },

    beneficiary: {
      type: String,
      trim: true,
    },

    beneficiaryEmail: {
      type: String,
      lowercase: true,
      trim: true,
    },

    beneficiaryPhone: {
      type: String,
    },

    /**
     * Registration Fee (structured like dues)
     */
    registration: {
      type: paymentSubSchema,
      default: () => ({}),
    },

    /**
     * Annual Dues (Map by Year)
     * Example:
     * dues.get("2024")
     */
    dues: {
      type: Map,
      of: paymentSubSchema,
      default: {},
    },
    debt: {
      type: Number,
      default: 0,
    },

    signupApproved: {
      type: Boolean,
      default: false,
    },

    signupDisapproved: {
      type: Boolean,
      default: true,
    },

    staffId: {
      type: String,
      unique: true,
      sparse: true,
    },

    pensionId: {
      type: String,
    },

    retirementYear: {
      type: Number,
    },
    // Inside Models/fortuneUsersModel.js (Schema Definition)
lastLogin: {
  type: Date,
  default: null
}, 

    googleId: {
      type: String,
    },

    registrationMethod: {
      type: String,
      enum: ['email', 'google'],
      default: 'email',
    },

    isVerified: {
      type: Boolean,
      default: false,
    },

    passwordResetToken: String,
    passwordResetTokenExpires: Date,

    refreshToken: String,
  },
  { timestamps: true }
);

// Hash password before saving
retireeUserSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

// Generate password reset token
retireeUserSchema.methods.createPasswordResetToken = function () {
  const resetToken = crypto.randomBytes(32).toString('hex');
  this.passwordResetToken = crypto
    .createHash('sha256')
    .update(resetToken)
    .digest('hex');
  this.passwordResetTokenExpires = Date.now() + 30 * 60 * 1000;
  return resetToken;
};

module.exports = mongoose.model('RetireeUser', retireeUserSchema);
