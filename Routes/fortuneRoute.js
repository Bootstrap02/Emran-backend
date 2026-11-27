const express = require('express');
const router = express.Router();
const products = require('../Controllers/fortuneCtrl.js');

router.post("/", products.createProduct);
router.get("/:id", products.getAProduct);
router.get("/", products.getProducts);
router.put("/:id", products.updateAProduct);
router.delete("/:id",  products.deleteAProduct);


module.exports = router;