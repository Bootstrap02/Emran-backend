// controllers/fortuneNewsEventsTemplateCtrl.js
const asyncHandler = require('express-async-handler');
const Template = require('../Models/fortuneNewsEventsTemplateModel');
const NewsEvent = require('../Models/fortuneNewsEventsModel');
const Admin = require('../Models/fortuneAdminModel');
const AdminActivityLog = require('../Models/adminActivityLogModel');

// Helper to log admin activity
async function logAdminActivity({ adminId, adminName, title, details, targetUser, targetUserName }) {
  try {
    await AdminActivityLog.create({
      admin: adminId,
      adminName,
      targetUser,
      targetUserName,
      title,
      details,
    });
  } catch (err) {
    console.error('AdminActivityLog write failed:', err.message || err);
  }
}

// 1. CREATE Template (Admin only)
const createTemplate = asyncHandler(async (req, res) => {
  const { templateType, templateName, templateDescription, contentTemplate, requiredFields, maxImages } = req.body;
  const { adminId } = req.params;

  if (!templateType || !templateName || !templateDescription || !contentTemplate) {
    res.status(400);
    throw new Error('Missing required template fields');
  }

  const admin = await Admin.findById(adminId);
  if (!admin) {
    res.status(404);
    throw new Error('Admin not found');
  }

  const template = await Template.create({
    templateType,
    templateName,
    templateDescription,
    contentTemplate,
    requiredFields: requiredFields || [],
    maxImages: maxImages || 5,
    createdBy: adminId,
  });

  await logAdminActivity({
    adminId,
    adminName: admin?.fullname || admin?.name || admin?.email || '',
    title: 'Create Template',
    details: `Created template: ${template.templateName} (${template.templateType})`,
    targetUser: template._id.toString(),
    targetUserName: template.templateName,
  });

  res.status(201).json({
    success: true,
    message: 'Template created successfully',
    template,
  });
});

// 2. GET ALL Templates (Admin + Public)
const getAllTemplates = asyncHandler(async (req, res) => {
  const templates = await Template.find({ isActive: true })
    .select('_id templateType templateName templateDescription requiredFields maxImages')
    .sort({ createdAt: -1 });

  res.json({
    success: true,
    count: templates.length,
    templates,
  });
});

// 3. GET Single Template by ID
const getTemplateById = asyncHandler(async (req, res) => {
  const template = await Template.findById(req.params.id);

  if (!template) {
    res.status(404);
    throw new Error('Template not found');
  }

  res.json({ success: true, template });
});

// 4. GET Templates by Type (e.g., all birthday templates)
const getTemplatesByType = asyncHandler(async (req, res) => {
  const { type } = req.params;

  const templates = await Template.find({ templateType: type, isActive: true })
    .select('_id templateType templateName templateDescription requiredFields maxImages')
    .sort({ createdAt: -1 });

  res.json({
    success: true,
    count: templates.length,
    templates,
  });
});

// 5. UPDATE Template (Admin only)
const updateTemplate = asyncHandler(async (req, res) => {
  const template = await Template.findById(req.params.id);

  if (!template) {
    res.status(404);
    throw new Error('Template not found');
  }

  const { templateName, templateDescription, contentTemplate, requiredFields, maxImages, isActive } = req.body;

  if (templateName) template.templateName = templateName;
  if (templateDescription) template.templateDescription = templateDescription;
  if (contentTemplate) template.contentTemplate = contentTemplate;
  if (requiredFields) template.requiredFields = requiredFields;
  if (maxImages !== undefined) template.maxImages = maxImages;
  if (isActive !== undefined) template.isActive = isActive;

  const updated = await template.save();

  res.json({
    success: true,
    message: 'Template updated successfully',
    template: updated,
  });
});

// 6. DELETE Template (Admin only)
const deleteTemplate = asyncHandler(async (req, res) => {
  const template = await Template.findById(req.params.id);

  if (!template) {
    res.status(404);
    throw new Error('Template not found');
  }

  await Template.findByIdAndDelete(req.params.id);

  res.json({ success: true, message: 'Template deleted successfully' });
});

// 7. CREATE News Event from Template
const createEventFromTemplate = asyncHandler(async (req, res) => {
  const { templateId, templateData, adminId } = req.body;

  const template = await Template.findById(templateId);
  if (!template) {
    res.status(404);
    throw new Error('Template not found');
  }

  // Build title and body from template
  const { greeting = '', mainText = '', closing = '' } = template.contentTemplate;
  
  // Replace placeholders in mainText with actual data
  let renderedMainText = mainText;
  Object.entries(templateData).forEach(([key, value]) => {
    renderedMainText = renderedMainText.replace(`{${key}}`, value);
  });

  const title = template.templateName;
  const body = `${greeting}${renderedMainText} ${closing}`.trim();

  const newsEvent = await NewsEvent.create({
    title,
    body,
    templateType: template.templateType,
    templateId,
    templateData,
    createdBy: adminId,
    image: [], // Will be populated via separate upload
  });

  const admin = await Admin.findById(adminId);
  await logAdminActivity({
    adminId,
    adminName: admin?.fullname || admin?.name || admin?.email || '',
    title: 'Create Event from Template',
    details: `Created event from template: ${template.templateName}`,
    targetUser: newsEvent._id.toString(),
    targetUserName: newsEvent.title,
  });

  res.status(201).json({
    success: true,
    message: 'Event created from template successfully',
    newsEvent,
  });
});

module.exports = {
  createTemplate,
  getAllTemplates,
  getTemplateById,
  getTemplatesByType,
  updateTemplate,
  deleteTemplate,
  createEventFromTemplate,
};
