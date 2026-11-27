// Controllers/fortuneNewsEventsCtrl.js

const asyncHandler = require('express-async-handler');
const Newsevent    = require('../Models/fortuneNewsEventsModel');
const AdminActivityLog = require('../Models/adminActivityLogModel');

// Same best-effort logging helper used in fortuneAdminCtrl.js — kept as an
// inline copy here (rather than importing from that file) since it just
// reads off `req`, matching how the rest of the codebase already does it.
async function logAdminActivityEntry({ req, title, details, targetUser, targetUserName }) {
  try {
    const adminId = req?.body?.adminId || req?.params?.adminId || req?.query?.adminId || req?.headers['x-admin-id'] || null;
    const adminName = req?.body?.adminName || req?.body?.fullname || '';
    await AdminActivityLog.create({ admin: adminId, adminName, title, details, targetUser: targetUser || null, targetUserName: targetUserName || '' });
  } catch (err) {
    console.error('AdminActivityLog write failed:', err.message || err);
  }
}

/* ── CREATE ──────────────────────────────────────────────────────────────── */
const createNewsevent = asyncHandler(async (req, res) => {
  const { title, body, category, eventDate } = req.body;
  const { id } = req.params;
  if (!title || !body) { res.status(400); throw new Error('Title and body are required'); }

  const newsevent = await Newsevent.create({
    title, body,
    category:  category  || 'general',
    eventDate: eventDate ? new Date(eventDate) : null,
    images:    [],
    createdBy: id,
  });

  // Log creation (best-effort)
  logAdminActivityEntry({ req, title: 'createNewsevent', details: `Created news/event "${newsevent.title}" (${newsevent._id})` }).catch(() => {});

  res.status(201).json({ success: true, message: 'News/Event created successfully', newsEvent: newsevent });
});

/* ── UPLOAD IMAGES ───────────────────────────────────────────────────────────
   Reads from req.processedImages — populated by productResizePhotos middleware
   after it resizes images with sharp and uploads them to Cloudinary.
   ALL images arrive in ONE request (not one per request).
─────────────────────────────────────────────────────────────────────────── */
const uploadNewseventImage = async (req, res) => {
  const { id } = req.params;
  try {
    const urls = req.processedImages || [];

    if (!Array.isArray(urls) || urls.length === 0) {
      return res.status(400).json({ message: 'No images were uploaded' });
    }

    const newsevent = await Newsevent.findByIdAndUpdate(
      id,
      { images: urls, image: urls[0] },  // image[0] for backward compat
      { new: true }
    );

    // Log image upload as an edit (best-effort)
    logAdminActivityEntry({ req, title: 'uploadNewseventImage', details: `Uploaded ${urls.length} image(s) to "${newsevent?.title || id}"` }).catch(() => {});

    res.status(201).json({ success: true, newsEvent: newsevent, images: urls });
  } catch (error) {
    console.error('[NewsEvent Upload Error]', error);
    res.status(500).json({ message: 'Internal Server Error' });
  }
};

/* ── GET ALL ─────────────────────────────────────────────────────────────── */
const getNewsevents = asyncHandler(async (req, res) => {
  const newsevents = await Newsevent.find().sort({ createdAt: -1 }).limit(50);
  res.json({ success: true, count: newsevents.length, newsEvents: newsevents });
});

/* ── GET ONE ─────────────────────────────────────────────────────────────── */
const getNewsevent = asyncHandler(async (req, res) => {
  const newsevent = await Newsevent.findById(req.params.id);
  if (!newsevent) { res.status(404); throw new Error('News/Event not found'); }
  res.json({ success: true, newsEvent: newsevent });
});

/* ── UPDATE ──────────────────────────────────────────────────────────────── */
const updateNewsevent = asyncHandler(async (req, res) => {
  const newsevent = await Newsevent.findById(req.params.id);
  if (!newsevent) { res.status(404); throw new Error('News/Event not found'); }
  const { title, body, category, eventDate } = req.body;
  if (title)     newsevent.title     = title;
  if (body)      newsevent.body      = body;
  if (category)  newsevent.category  = category;
  if (eventDate) newsevent.eventDate = new Date(eventDate);
  const updated = await newsevent.save();

  // Log update (best-effort)
  logAdminActivityEntry({ req, title: 'updateNewsevent', details: `Updated news/event "${updated.title}" (${updated._id})` }).catch(() => {});

  res.json({ success: true, message: 'News/Event updated', newsEvent: updated });
});

/* ── DELETE ──────────────────────────────────────────────────────────────── */
const  deleteNewsevent = asyncHandler(async (req, res) => {
  const newsevent = await Newsevent.findById(req.params.id);
  if (!newsevent) { res.status(404); throw new Error('News/Event not found'); }
  await Newsevent.findByIdAndDelete(req.params.id);

  // Log deletion (best-effort)
  logAdminActivityEntry({ req, title: 'deleteNewsevent', details: `Deleted news/event "${newsevent.title}" (${req.params.id})` }).catch(() => {});

  res.json({ success: true, message: 'News/Event deleted successfully' });
});



/* ── DELETE ALL ──────────────────────────────────────────────────────────── */
const deleteAllNewsevents = asyncHandler(async (req, res) => {
  const result = await Newsevent.deleteMany({}); // empty filter = delete everything
  
  if (result.deletedCount === 0) {
    return res.status(404).json({ 
      success: false, 
      message: 'No News/Events found to delete' 
    });
  }

  // Log bulk deletion (best-effort)
  logAdminActivityEntry({ req, title: 'deleteAllNewsevents', details: `Deleted ALL news/events (${result.deletedCount} item(s))` }).catch(() => {});

  res.json({ 
    success: true, 
    message: `${result.deletedCount} News/Event(s) deleted successfully`,
    deletedCount: result.deletedCount
  });
});


module.exports = {
  createNewsevent, uploadNewseventImage,
  getNewsevents, getNewsevent,
  updateNewsevent, deleteNewsevent, deleteAllNewsevents, // export new one
};
