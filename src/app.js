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
const apiRateLimit = require('./middleware/rateLimit');

const app = express();
app.set('trust proxy', env.trustProxy);
const production = process.env.NODE_ENV === 'production';
const slowRequestMs = Math.max(1000, Number(process.env.SLOW_REQUEST_LOG_MS) || 5000);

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
app.use('/api', apiRateLimit);
const skipRequestLog = (req) => /^\/api\/(?:center\/)?drive\/callback\/?$/.test(req.path);
const loggedPath = (req) => {
    const action = req.query?.action;
    return typeof action === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(action)
        ? `${req.path}?action=${action}`
        : req.path;
};
if (production) {
    app.use((req, res, next) => {
        if (skipRequestLog(req)) return next();
        const started = process.hrtime.bigint();
        const requestPath = loggedPath(req);
        req.logPath = requestPath;
        let logged = false;
        const log = (aborted = false) => {
            if (logged) return;
            logged = true;
            const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
            const status = res.statusCode;
            if (aborted || status >= 400 || durationMs >= slowRequestMs) {
                const line = `[request] ${req.method} ${requestPath} ${aborted ? 'ABORTED' : status} ${durationMs.toFixed(0)}ms`;
                if (status >= 500 || aborted) console.error(line);
                else console.warn(line);
            }
        };
        res.once('finish', () => log());
        res.once('close', () => {
            if (!res.writableFinished) log(true);
        });
        next();
    });
} else {
    app.use(morgan('dev', { skip: skipRequestLog }));
}

// Endpoint publik untuk pengecekan host/browser; letakkan sebelum route API.
app.get('/', (req, res) => res.status(200).json({ success: true, message: 'MgoApi is running.' }));
app.get('/favicon.ico', (req, res) => res.status(204).end());

app.use('/api', csrfProtection, authRequestBody);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use('/api/center/drive', require('./routes/DriveRoutes'));
app.use('/api/drive', require('./routes/DriveRoutes'));
app.use('/api/center', require('./routes/CenterRoutes'));
app.use('/api', routes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
