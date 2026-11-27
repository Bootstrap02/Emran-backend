const multer = require('multer');
const sharp = require('sharp');
const path = require('path');
const { promises: fsPromises } = require('fs');
const {uploadImage} = require('../Utils/cloudinary');


const createDirectory = async (directoryPath) => {
    try {
        await fsPromises.mkdir(directoryPath, { recursive: true });
        console.log(`Directory created: ${directoryPath}`);
    } catch (error) {
        console.error(`Error creating directory ${directoryPath}:`, error);
        throw error;
    }
};

const deleteDirectory = async (directoryPath) => {
    try {
        const absolutePath = path.resolve(__dirname, directoryPath);
        await fsPromises.rm(absolutePath, { recursive: true });
        console.log(`Directory deleted: ${absolutePath}`);
    } catch (error) {
        console.error(`Error deleting directory ${directoryPath}:`, error);
        throw error;
    }
};

const multerStorage = multer.diskStorage({
    destination: async function (req, file, cb) {
        const destinationPath = path.join(__dirname, '../public/images');
        await createDirectory(destinationPath);
        cb(null, destinationPath);
    },
    filename: function (req, file, cb) {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
        cb(null, file.fieldname + '-' + uniqueSuffix + '.jpeg');
    },
});


const multerFilter = (req, file, cb) => {
    const allowedMimeTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/svg+xml'];

    if (allowedMimeTypes.includes(file.mimetype)) {
        cb(null, true);
    } else {
        console.log('MULTER FILTER REJECTED FILE:', file.originalname, file.mimetype);
        cb({ message: 'Not an allowed image format! Please upload only JPG, JPEG, PNG, or SVG images.' }, false);
    }
};


const uploadPhotos = multer({
    storage: multerStorage,
    fileFilter: multerFilter,
    limits: { fieldSize: 5000000 },
});

const productResizePhotos = async (req, res, next) => {
    console.log('=== UPLOAD DEBUG START ===');
    console.log('URL:', req.originalUrl);
    console.log('Content-Type header:', req.headers['content-type']);
    console.log('req.files:', req.files);
    console.log('req.body:', req.body);
    console.log('=== UPLOAD DEBUG END ===');

    if (!req.files) {
        return next();
    }

    const productImagesPath = path.join(__dirname, '../public/images/products');
        console.log(req.files)
    try {
        await createDirectory(productImagesPath);

        const imageUploadPromises = req.files.map(async (file) => {
            try {
                const outputImagePath = path.join(productImagesPath, file.filename);

                await sharp(file.path)
                    .resize(300, 300)
                    .toFormat('jpeg')
                    .jpeg({ quality: 90 })
                    .toFile(outputImagePath);

                const uploadedImage = await uploadImage(outputImagePath);

                if (uploadedImage && uploadedImage.secure_url) {
                    await fsPromises.unlink(file.path);
                    return uploadedImage.secure_url;
                } else {
                    console.error('Error uploading image to Cloudinary:', uploadedImage);
                    return null;
                }
            } catch (error) {
                console.error('Error processing file:', error);
                return null;
            }
        });

        const uploadedImages = await Promise.all(imageUploadPromises);

        req.processedImages = uploadedImages.filter(url => url !== null);

        await deleteDirectory(productImagesPath);
    } catch (error) {
        console.error('Error creating directory or processing images:', error);
    }

    next();
};


const blogResizePhotos = async (req, res, next) => {
    if (!req.files) {
        return next();
    }

    await Promise.all(req.files.map(async (file) => {
        try {
            await sharp(file.path)
                .resize(300, 300)
                .toFormat('jpeg')
                .jpeg({ quality: 90 })
                .toFile(`/public/images/blogs/${file.filename}`);

            await fsPromises.unlink(file.path);

        } catch (error) {
            console.error('Error processing file:', error);
        }
    }));

    next();
};


module.exports = { uploadPhotos, productResizePhotos, blogResizePhotos, deleteDirectory };
