const whiteList = [
'https://campusify.net', 
'ws://campusify.net', 
'https://campusifytest.vercel.app',
'https://emran.center',
'http://localhost:3000',
'http://localhost:3001',
'https://cataloguea-nagn.vercel.app',
'https://emran-admin.vercel.app',
];
const corsOptions = {
    origin: (origin, callback) => {
        if (whiteList.indexOf(origin) !== -1 || !origin) {
            callback(null, true)
        } else {
            callback(new Error('Not allowed by CORS'))
        }
    },
    optionsSuccessStatus: 200,
}

module.exports = corsOptions;
// const allowedOrigins = [
//   'https://campusify.net',
//   'http://campusify.net',
//   'https://www.campusify.net',
//   'https://campusifytest.vercel.app',
//   'https://mobilretirees.vercel.app',
//   'https://cataloguea.vercel.app',
//   'http://localhost:3001'
// ];

// const corsOptions = {
//   origin: (origin, callback) => {
//     if (!origin || allowedOrigins.includes(origin)) {
//       callback(null, true);
//     } else {
//       console.log('CORS blocked:', origin);
//       callback(new Error('Not allowed by CORS'));
//     }
//   },
//   credentials: true,
//   optionsSuccessStatus: 200,
// };

// module.exports = corsOptions;
