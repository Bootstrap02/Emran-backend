const express = require('express');
const app = express();
const { notFound, errorHandler } = require('./Middlewares/errorHandler');
const mongoose = require('mongoose');
const env = require('dotenv').config();
const dbConnect = require('./Config/dbConnect');
const PORT = process.env.PORT || 3000;
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const corsOptions = require('./Config/corsOptions');
const http = require('http');

dbConnect();

// Body parsing middleware
app.use(express.json());
app.use(cookieParser());
app.use(express.urlencoded({ extended: true }));
app.use(morgan('dev'));
app.use(cors(corsOptions));
require("./Middlewares/cronJobs");

// ─────────────────────────────────────────────────────────────────────────────
// EMRAN — ExxonMobil Retirees Association of Nigeria
// Routes below are IDENTICAL (same paths, same order) to the ones that were in
// the shared Campusbuy backend, so the front end only needs a new base URL.
// ─────────────────────────────────────────────────────────────────────────────

//Mobil
 app.use('/mobilcreateuser', require('./Routes/fortuneAuthRoute'));
 app.use('/mobilcreateadmin', require('./Routes/fortuneAdminRoute'));
 app.use('/mobilcreatealert', require('./Routes/fortuneAlertRoute'));
 app.use('/mobilcreatemessages', require('./Routes/fortuneMessagesRoute'));

app.use('/mobilcreatenewseventsimage', require('./Routes/newseventsImageRoute'));
app.use('/mobilcreatenewsevents', require('./Routes/fortuneNewsEventsRoute'));
app.use('/api/news-events', require('./Routes/fortuneNewsEventsRoute'));
app.use('/api/news-templates', require('./Routes/fortuneNewsEventsTemplateRoute'));
 app.use('/mobilcreatenotifications', require('./Routes/fortuneNotificationsRoute'));
 app.use('/mobilcreatecandidates', require('./Routes/fortuneCandidatesRoute'));
 app.use('/mobilcreateelection', require('./Routes/electionRoute'));
app.use('/mobilcreatepayment', require('./Routes/paymentRoutes'));
 // Admin activity logs
 app.use('/adminactivitylogs', require('./Routes/adminActivityLogRoute'));

// Bulk mail (EMRAN Technical Support sender) — same path as before
app.use('/bulkmail', require('./Routes/bulkMailRoute'));

app.use(notFound);
app.use(errorHandler);

// Same startup behaviour as the original: start listening once MongoDB is open.
// (The WebSocket chat server belonged to Campusify and is not part of EMRAN.)
mongoose.connection.once('open', () => {
    console.log('connected to MongoDB');
    const server = http.createServer(app);
    server.listen(PORT, () => {
      console.log(`Server running on Port ${PORT}`);
    });
});
