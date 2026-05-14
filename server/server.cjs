const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const cors = require('cors');

const app = express();

const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

const uploadTempDir = path.join(__dirname, '..', 'uploads', 'temp');
const dataDir = path.join(__dirname, 'data');
const willsDbPath = path.join(dataDir, 'wills.json');

const MAX_JSON_BYTES = '512kb';
const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const MAX_DOCUMENTS = 20;
const ADDRESS_PATTERN = /^0x[a-fA-F0-9]{40}$/;
const BYTES32_PATTERN = /^0x[a-fA-F0-9]{64}$/;
const ALLOWED_MIME_TYPES = new Set([
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg',
    'image/png'
]);
const ALLOWED_EXTENSIONS = new Set(['.pdf', '.doc', '.docx', '.jpg', '.jpeg', '.png']);

function ensureDirectory(directory) {
    if (!fs.existsSync(directory)) {
        fs.mkdirSync(directory, { recursive: true });
    }
}

ensureDirectory(uploadTempDir);

app.disable('x-powered-by');
app.use((req, res, next) => {
    req.requestId = crypto.randomUUID();
    res.setHeader('X-Request-Id', req.requestId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    next();
});

app.use(cors({
    origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
            callback(null, true);
            return;
        }

        callback(new Error('Origin not allowed by CORS'));
    }
}));

function createRateLimiter({ windowMs, maxRequests }) {
    const buckets = new Map();

    return (req, res, next) => {
        const now = Date.now();
        const key = req.ip || req.socket.remoteAddress || 'unknown';
        const bucket = buckets.get(key);

        if (!bucket || bucket.resetAt <= now) {
            buckets.set(key, { count: 1, resetAt: now + windowMs });
            next();
            return;
        }

        bucket.count += 1;
        if (bucket.count > maxRequests) {
            res.setHeader('Retry-After', Math.ceil((bucket.resetAt - now) / 1000).toString());
            res.status(429).json({
                success: false,
                error: 'Too many requests. Please wait and try again.',
                requestId: req.requestId
            });
            return;
        }

        next();
    };
}

app.use('/api/', createRateLimiter({ windowMs: 60 * 1000, maxRequests: 120 }));
app.use(express.json({ limit: MAX_JSON_BYTES }));

function readWills() {
    ensureDirectory(dataDir);
    if (!fs.existsSync(willsDbPath)) {
        return {};
    }

    try {
        return JSON.parse(fs.readFileSync(willsDbPath, 'utf8'));
    } catch (error) {
        console.error('Unable to read wills database:', error);
        return {};
    }
}

function writeWills(wills) {
    ensureDirectory(dataDir);
    const tempPath = `${willsDbPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(wills, null, 2));
    fs.renameSync(tempPath, willsDbPath);
}

function normalizeAddress(address) {
    return typeof address === 'string' ? address.trim().toLowerCase() : '';
}

function isAddress(address) {
    return ADDRESS_PATTERN.test(address);
}

function isBytes32(value) {
    return typeof value === 'string' && BYTES32_PATTERN.test(value);
}

function sanitizeString(value, maxLength = 160) {
    if (typeof value !== 'string') {
        return '';
    }

    return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLength);
}

function toArray(value) {
    return Array.isArray(value) ? value : [];
}

function createAuditEvent(action, severity = 'info', details = '') {
    return {
        id: crypto.randomUUID(),
        action,
        severity,
        details,
        timestamp: new Date().toISOString()
    };
}

function validateWillPayload(payload) {
    const errors = [];
    const assets = toArray(payload.assets);
    const beneficiaries = toArray(payload.beneficiaries);
    const documentHashes = toArray(payload.documentHashes);

    if (assets.length > 100) {
        errors.push('A will can contain at most 100 assets.');
    }

    if (beneficiaries.length > 50) {
        errors.push('A will can contain at most 50 beneficiaries.');
    }

    for (const beneficiary of beneficiaries) {
        if (!isAddress(normalizeAddress(beneficiary.address))) {
            errors.push(`Invalid beneficiary wallet address for ${sanitizeString(beneficiary.name || 'unknown beneficiary')}.`);
        }

        const allocation = Number(beneficiary.allocation);
        if (!Number.isFinite(allocation) || allocation < 0 || allocation > 100) {
            errors.push('Beneficiary allocations must be numbers between 0 and 100.');
        }
    }

    const allocationTotal = beneficiaries.reduce((sum, beneficiary) => sum + Number(beneficiary.allocation || 0), 0);
    if (allocationTotal > 100) {
        errors.push('Total beneficiary allocation cannot exceed 100%.');
    }

    for (const hash of documentHashes) {
        if (!isBytes32(hash)) {
            errors.push('Document hashes must be Solidity bytes32 values.');
        }
    }

    return errors;
}

function sanitizeWillPayload(payload, walletAddress) {
    const auditTrail = toArray(payload.auditLog)
        .slice(0, 100)
        .map((event) => ({
            id: sanitizeString(event.id, 80) || crypto.randomUUID(),
            action: sanitizeString(event.action, 200),
            severity: ['info', 'warning', 'critical'].includes(event.severity) ? event.severity : 'info',
            details: sanitizeString(event.details, 300),
            timestamp: sanitizeString(event.timestamp, 40) || new Date().toISOString()
        }));

    return {
        userAddress: walletAddress,
        willType: sanitizeString(payload.willType || 'Simple Will', 80),
        status: sanitizeString(payload.status || 'draft', 30),
        txHash: sanitizeString(payload.txHash || '', 100),
        assets: toArray(payload.assets).slice(0, 100),
        beneficiaries: toArray(payload.beneficiaries).slice(0, 50),
        triggers: toArray(payload.triggers).slice(0, 20),
        rules: toArray(payload.rules).slice(0, 50),
        documentHashes: toArray(payload.documentHashes).filter(isBytes32).slice(0, 50),
        willTypeFormData: payload.willTypeFormData && typeof payload.willTypeFormData === 'object' ? payload.willTypeFormData : {},
        documentData: payload.documentData && typeof payload.documentData === 'object' ? payload.documentData : {},
        is2FAEnabled: Boolean(payload.is2FAEnabled),
        isBiometricsEnabled: Boolean(payload.isBiometricsEnabled),
        lastPing: Number.isFinite(Number(payload.lastPing)) ? Number(payload.lastPing) : undefined,
        auditLog: [
            createAuditEvent('Will profile saved', 'info', 'Server accepted and persisted the latest encrypted-planning state.'),
            ...auditTrail
        ].slice(0, 100),
        updatedAt: new Date().toISOString()
    };
}

const upload = multer({
    dest: uploadTempDir,
    limits: {
        files: MAX_DOCUMENTS,
        fileSize: MAX_DOCUMENT_BYTES
    },
    fileFilter(_req, file, callback) {
        const ext = path.extname(file.originalname).toLowerCase();

        if (!ALLOWED_MIME_TYPES.has(file.mimetype) || !ALLOWED_EXTENSIONS.has(ext)) {
            callback(new Error('Unsupported document format. Upload PDF, DOC, DOCX, JPG, JPEG, or PNG files only.'));
            return;
        }

        callback(null, true);
    }
});

function cleanupFiles(files) {
    for (const file of toArray(files)) {
        if (file.path && fs.existsSync(file.path)) {
            fs.unlinkSync(file.path);
        }
    }
}

const simulateIPFSUpload = async (fileBuffer) => {
    const mockCid = crypto.createHash('sha256').update(fileBuffer).digest('hex').slice(0, 32);
    return `ipfs://Qm${mockCid}MockHashForDigitalWillApp`;
};

app.get('/api/health', (_req, res) => {
    res.json({
        ok: true,
        service: 'willsys-document-api',
        security: {
            corsOrigins: allowedOrigins,
            maxDocumentMb: MAX_DOCUMENT_BYTES / 1024 / 1024,
            rateLimitPerMinute: 120
        }
    });
});

app.post('/api/save-will', (req, res) => {
    const walletAddress = normalizeAddress(req.body.userAddress);

    if (!isAddress(walletAddress)) {
        return res.status(400).json({ success: false, error: 'A valid userAddress is required.', requestId: req.requestId });
    }

    const validationErrors = validateWillPayload(req.body);
    if (validationErrors.length > 0) {
        return res.status(422).json({ success: false, errors: validationErrors, requestId: req.requestId });
    }

    const wills = readWills();
    wills[walletAddress] = sanitizeWillPayload(req.body, walletAddress);
    writeWills(wills);

    res.json({ success: true, will: wills[walletAddress], requestId: req.requestId });
});

app.get('/api/get-will/:address', (req, res) => {
    const walletAddress = normalizeAddress(req.params.address);

    if (!isAddress(walletAddress)) {
        return res.status(400).json({ success: false, error: 'A valid wallet address is required.', requestId: req.requestId });
    }

    const wills = readWills();
    const will = wills[walletAddress];

    if (!will) {
        return res.status(404).json({ success: false, error: 'No saved will found for this wallet', requestId: req.requestId });
    }

    res.json(will);
});

app.get('/api/security-report/:address', (req, res) => {
    const walletAddress = normalizeAddress(req.params.address);

    if (!isAddress(walletAddress)) {
        return res.status(400).json({ success: false, error: 'A valid wallet address is required.', requestId: req.requestId });
    }

    const will = readWills()[walletAddress];
    if (!will) {
        return res.status(404).json({ success: false, error: 'No saved will found for this wallet', requestId: req.requestId });
    }

    res.json({
        success: true,
        walletAddress,
        updatedAt: will.updatedAt,
        controls: {
            hasDocuments: toArray(will.documentHashes).length > 0,
            hasFullAllocation: toArray(will.beneficiaries).reduce((sum, beneficiary) => sum + Number(beneficiary.allocation || 0), 0) === 100,
            has2FA: Boolean(will.is2FAEnabled),
            hasBiometrics: Boolean(will.isBiometricsEnabled),
            auditEvents: toArray(will.auditLog).length
        },
        requestId: req.requestId
    });
});

app.post('/api/upload-will-documents', upload.array('documents'), async (req, res) => {
    try {
        if (!req.files || req.files.length === 0) {
            return res.status(400).json({ success: false, error: 'No documents uploaded', requestId: req.requestId });
        }

        const walletAddress = normalizeAddress(req.body.walletAddress);
        if (walletAddress && !isAddress(walletAddress)) {
            return res.status(400).json({ success: false, error: 'Invalid walletAddress supplied with upload.', requestId: req.requestId });
        }

        const processedDocuments = [];

        for (const file of req.files) {
            const fileBuffer = fs.readFileSync(file.path);
            const hexHash = crypto.createHash('sha256').update(fileBuffer).digest('hex');
            const bytes32Hash = `0x${hexHash}`;
            const storageUrl = await simulateIPFSUpload(fileBuffer);
            const [rawCategory, ...originalNameParts] = file.originalname.split('_');
            const category = sanitizeString(rawCategory || 'document', 40).toLowerCase();
            const originalName = sanitizeString(originalNameParts.join('_') || file.originalname, 180);

            processedDocuments.push({
                category,
                fileName: originalName,
                hash: bytes32Hash,
                storageUrl,
                sizeBytes: file.size,
                uploadedAt: new Date().toISOString()
            });

            fs.unlinkSync(file.path);
        }

        res.json({
            success: true,
            documents: processedDocuments,
            message: 'Documents successfully hashed and stored.',
            requestId: req.requestId
        });

    } catch (error) {
        cleanupFiles(req.files);
        console.error('Document upload error:', error);
        res.status(500).json({ success: false, error: 'Internal server error during document processing', requestId: req.requestId });
    }
});

app.use((error, _req, res, _next) => {
    if (error instanceof multer.MulterError) {
        res.status(400).json({ success: false, error: error.message });
        return;
    }

    res.status(400).json({ success: false, error: error.message || 'Bad request' });
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
    console.log(`Document Hashing API running on port ${PORT}`);
});
