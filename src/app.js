require('./config/env');

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');

const env = require('./config/env');
const routes = require('./routes');
const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/errorHandler');
const csrfProtection = require('./middleware/csrfProtection');
const authRequestBody = require('./middleware/authRequestBody');

const app = express();
app.set('trust proxy', env.trustProxy);

const corsOptions = {
    origin(origin, callback) {
        if (!origin || env.allowedOrigins.includes(origin)) {
            callback(null, true);
        } else {
            callback(null, false);
        }
    },
    credentials: true,
    exposedHeaders: ['X-MGO-Store-ID', 'X-MGO-Notifications-Version'],
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Client-Type'],
    maxAge: 86400,
    optionsSuccessStatus: 200,
};

app.use(helmet());
app.use(cors(corsOptions));
app.use('/api', csrfProtection, authRequestBody);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(
    morgan('dev', { skip: (req) => /^\/api\/(?:center\/)?drive\/callback\/?$/.test(req.path) })
);

app.use('/api/center/drive', require('./routes/DriveRoutes'));
app.use('/api/drive', require('./routes/DriveRoutes'));
app.use('/api/center', require('./routes/CenterRoutes'));
app.use('/api', routes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
