// routes/fortuneNewsEventsTemplateRoute.js
const express = require('express');
const router = express.Router();
const {
  createTemplate,
  getAllTemplates,
  getTemplateById,
  getTemplatesByType,
  updateTemplate,
  deleteTemplate,
  createEventFromTemplate,
} = require('../Controllers/fortuneNewsEventsTemplateCtrl.js');

// Template management
router.get('/type/:type', getTemplatesByType); // GET /api/news-templates/type/birthday - MUST BE BEFORE /:id
router.post('/create/:adminId', createTemplate); // POST /api/news-templates/create/:adminId
router.post('/event/create', createEventFromTemplate); // POST /api/news-templates/event/create
router.get('/', getAllTemplates); // GET /api/news-templates - all active templates
router.get('/:id', getTemplateById); // GET /api/news-templates/:id - MUST BE AFTER /type/:type
router.put('/:id', updateTemplate); // PUT /api/news-templates/:id
router.delete('/:id', deleteTemplate); // DELETE /api/news-templates/:id

module.exports = router;
