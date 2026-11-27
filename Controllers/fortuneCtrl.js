const Product = require('../Models/fortuneModel');
const asyncHandler = require('express-async-handler');
const User = require('../Models/fortuneUsersModel');
const slugify = require('slugify');
const { deleteImage } = require('../Utils/cloudinary');
const fs = require('fs');


const createProduct = asyncHandler(
  async (req, res) => {
    const { _id,  mobile } = req.user;
    console.log(req.user)
    let user = await User.findById(_id);
    try {
      if (req.body.title ) {
        req.body.slug = slugify(req.body.title);
      }
      if (!req.body.seller) {
        req.body.seller = user.firstname;
      }
      if (!req.body.sellerId) {
        req.body.sellerId = _id;
      }
      if (!req.body.sellerImage) {
        req.body.sellerImage = user.image[0]; // Wrap the image in an array if it's not already
      }
      if (!req.body.mobile) {
        req.body.mobile = mobile;
      }
      const newProduct = await Product.create(req.body);

      user = await User.findByIdAndUpdate(_id, {
        $push: { yourproducts: newProduct._id },
      }, { new: true });

      await user.save();
      return res.status(201).json(newProduct);

    } catch (error) {
      if (error) {
        throw new Error(error)
      }
    }
  }
);

const newGetProducts = asyncHandler(
  async (req, res) => {
    const products = await Product.find();
    if (!products) {
      res.status(401)
      throw new Error('No Products found!')
    } else {
      res.status(200).json(products)
    }
  }
);


const getAProduct = asyncHandler(async (req, res) => {
  const productId = req.params.id;

  // Validate productId (you can use a validation library for more robust validation)
  if (!productId) {
    return res.status(400).json({ error: 'Invalid product ID' });
  }

  try {
    const product = await Product.findOne({ _id: productId });

    if (!product) {
      return res.status(404).json({ error: 'Product not found!' });
    }
    const seller = await User.findOne({ _id: product.sellerId });
    const sellerProduct = seller.yourproducts;
    if (!seller) {
      return res.status(404).json({ error: "Seller's products not found!" });
    } else {
      return res.status(200).json(product);
    }
    // return res.status(200).json({ product, sellerProduct });    }
  } catch (error) {
    console.error('Error:', error);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
});

const getProducts = asyncHandler(
  async (req, res) => {


    try {

      //filtering products

      const queryObj = { ...req.query };
      const excludeFields = ['page', 'sort', 'limit', 'fields'];
      excludeFields.forEach(el => delete queryObj[el]);
      let queryStr = JSON.stringify(queryObj);
      queryStr = queryStr.replace(/\b(gte|gt|lte|lt)\b/g, match => `$${match}`);

      let query = Product.find(JSON.parse(queryStr));

      console.log(queryObj, req.query)

      //sorting products
      if (req.query.sort) {
        const sortBy = req.query.sort.split(",").join(" ");
        query = query.sort(sortBy);
      } else {
        query = query.sort('-createdAt');
      }


      //spliting the fields

      if (req.query.fields) {
        const fields = req.query.fields.split(",").join(" ");
        query = query.select(fields);
      } else {
        query = query.select('-__v');
      }


      //pagination

      const page = req.query.page * 1 || 1;
      const limit = req.query.limit * 1 || 20;
      const skip = (page - 1) * limit;
      console.log(page, limit, skip);
      query = query.skip(skip).limit(limit);
      if (req.query.page) {
        const numProducts = await Product.countDocuments();
        if (skip >= numProducts) { throw new Error('This page does not exist') };
      }


      const products = await query;
      if (products.length === 0) {
        res.status(404).json({ success: false, error: 'No products found!' });
      } else {
        res.status(200).json({ success: true, data: products });
      }
    } catch (error) {
      console.error(error);
      res.status(500).json({ success: false, error: 'Internal Server Error' });
    }

  }
);

const searchProducts = asyncHandler(async (req, res) => {
  try {
    const { search } = req.query;

    // Initialize the base query
    let query = Product.find();

    // Add search criteria if keywords are provided
    if (search) {
      const searchKeywords = search.split(" ").filter(word => word.trim() !== "");
      const searchRegexArray = searchKeywords.map(keyword => new RegExp(keyword, 'i'));
      const searchCriteria = searchRegexArray.map(regex => ({
        $or: [
          { title: { $regex: regex } },
          { description: { $regex: regex } },
        ]
      }));
      query = query.or(searchCriteria);
    }

    // Sorting products
    if (req.query.sort) {
      const sortBy = req.query.sort.split(",").join(" ");
      query = query.sort(sortBy);
    } else {
      query = query.sort('-createdAt');
    }

    // Splitting the fields...
    if (req.query.fields) {
      const fields = req.query.fields.split(",").join(" ");
      query = query.select(fields);
    } else {
      query = query.select('-__v');
    }

    // Apply the limit to the query
    let limit = req.query.limit ? Math.min(Number(req.query.limit), 100) : 100; // Cap the limit at 500
    query = query.limit(limit);

    // Execute the query
    const products = await query;

    if (products.length === 0) {
      res.status(404).json({ success: false, error: 'No products found!' });
    } else {
      res.status(200).json({ success: true, data: products });
    }
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: 'Internal Server Error' });
  }
});


const updateAProduct = asyncHandler(async (req, res) => {
  const productId = req.params.id;

  try {

    const product = await Product.findOne({ _id: productId }).exec();
    if (!product) {
      res.status(404).json({ error: 'Product not found!' });
    } else {
      // Update product properties based on request body
      if (req.body.title) product.title = req.body.title;
      if (req.body.promoPrice) product.promoPrice = req.body.promoPrice;
      if (req.body.promoQuantity) product.promoQuantity = req.body.promoQuantity;
      if (req.body.title) product.slug = slugify(req.body.title);
      if (req.body.description) product.description = req.body.description;
      if (req.body.mobile) product.mobile = req.body.mobile;
      if (req.body.details) product.details = req.body.details;
      if (req.body.seller) product.seller = req.body.seller;
      if (req.body.sellerLocation) product.sellerLocation = req.body.sellerLocation;

      const newProduct = await product.save();
      res.status(200).json(newProduct);
    }
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});


const deleteAProduct = asyncHandler(
  async (req, res) => {
    const goods = req.params; // Retrieve the product's ID from the request body
    const product = await Product.findOne({ _id: goods.id }).exec(); // Use _id instead of id

    if (!product) {
      res.status(404).json({ message: 'Product not found' });

    } else {
      // Check if the product making the request has the "admin" role

      try {
        await product.deleteOne({ _id: product.id });
        res.status(200).json({ message: `Product: ${product.title}  deleted successfully.` });
      } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Internal Server Error' });
      }
    }
  }
);

//     const deleteAllProducts = asyncHandler(async (req, res) => {
//     try {
//         const result = await Product.deleteMany({});

//         return res.status(200).json({ message: `Deleted ${result.deletedCount} products successfully.` });
//     } catch (error) {
//         console.error(error);
//         res.status(500).json({ message: 'Internal Server Error' });
//     }
// });


const uploadImages = async (req, res) => {
  const { id } = req.params;
  try {
    const urls = req.processedImages || [];
    const findProduct = await Product.findByIdAndUpdate(id, {
      images: urls,
    }, { new: true });

    res.status(201).json(findProduct);
    console.log("Product:", findProduct);

  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Internal Server Error' });
  }
};



const deleteImages = asyncHandler(async (req, res) => {
  const { public_id } = req.params;
  const { id } = req.body;

  try {
    // Find the product by its ID
    const findProduct = await Product.findOne({ _id: id });

    if (!findProduct) {
      return res.status(404).json({ message: 'Product not found' });
    }

    // Remove the specified image ID from the images array
    findProduct.images = findProduct.images.filter((image) => image.public_id !== public_id);

    // Save the updated product
    const updatedProduct = await findProduct.save();

    // Delete the image from storage
    await deleteImage(public_id, "images");

    res.status(201).json({ updatedProduct, message: 'Image deleted successfully' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Internal Server Error' });
  }
});




module.exports = {
  createProduct,
  getAProduct,
  getProducts,
  searchProducts,
  updateAProduct,
  deleteAProduct,
  uploadImages,
  deleteImages,
  newGetProducts,
};