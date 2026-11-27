const mongoose = require('mongoose');

// Declare the Schema of the Mongo model
var fortuneSchema = new mongoose.Schema({
    title: {
        type: String,
        trim: true
    },
    slug: {
        type: String,
        lowerCase: true,
        required: true
    },
    description: {
        type: String,
    },
    details: {
        type: String,
    },
    seller: {
        type: String,
    },
    mobile: {
        type: String,       
    },
    sellerId: {
        type: String,
    },
    sellerImage: {
        type: String,
    },
    sellerLocation: {
        type: String,
    },
    promoPrice: {
        type: String,
    },
    promoQuantity: {
        type: String,
    },
    images: [],
    color: {
        type: String
    },
    premiumServices: {
        type: Boolean,
        default: true,
        timestamps: true // Store the timestamp when the user becomes premium
    },
    ratings: [{
        star: { type: Number, min: 1, max: 5 },
        comment: String,
        postedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" }
    }],
    totalRating: {
        type: Number,
        default: 0
    },
}, { timestamps: true });

// Export the model
module.exports = mongoose.model('Product', fortuneSchema);
