// Require the cloudinary library
const cloudinary = require('cloudinary').v2;

// Return "https" URLs by setting secure: true
cloudinary.config({
  secure: true
});

// Log the configuration
// console.log(cloudinary.config());



const uploadImage = async (imagePath) => {
  // Use the uploaded file's name as the asset's public ID and 
  // allow overwriting the asset with new versions
  const options = {
      use_filename: true,
      unique_filename: false,
      overwrite: true,
  };

  try {
      // Upload the image
      const result = await cloudinary.uploader.upload(imagePath, options);
      console.log(result);
      return {
          secure_url: result.secure_url,
          public_id: result.public_id,
          asset_id: result.asset_id,
      };
  } catch (error) {
      console.error('Error uploading image to Cloudinary:', error);
      return null;
  }
};



const deleteImage = (image) => {
    // Delete an image
     cloudinary.uploader.destroy(image).then((result) => console.log(result));
};


const deleteOldImages = async () => {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  // Fetch images older than 30 days
  const olderImages = await cloudinary.search
      .expression(`uploaded_at < ${thirtyDaysAgo.toISOString()}`)
      .max_results(100)  // Adjust max_results as needed
      .execute();

  // Delete each older image
  for (const image of olderImages.resources) {
      await deleteImage(image);
      // Add a delay to avoid rate limiting (adjust as needed)
      await setTimeoutPromise(1000);
  }
};

// Uploads a receipt (image OR pdf) straight from memory — nothing is written to disk.
// resource_type 'auto' lets Cloudinary accept PDFs as well as images.
// Every upload gets its own unique public id, so one member's receipt can never overwrite another's.
const uploadReceipt = (buffer, { folder = 'emran/dues-receipts' } = {}) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder, resource_type: 'auto', use_filename: false, unique_filename: true, overwrite: false },
      (error, result) => {
        if (error || !result) return reject(error || new Error('Cloudinary returned no result'));
        resolve({
          secure_url: result.secure_url,
          public_id: result.public_id,
          resource_type: result.resource_type,
          format: result.format,
        });
      }
    );
    stream.end(buffer);
  });

module.exports = { uploadImage, uploadReceipt, deleteImage, deleteOldImages };