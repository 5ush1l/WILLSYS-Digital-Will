const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const cors = require('cors');

const app = express();
const allowedOrigin = process.env.CORS_ORIGIN || 'http://localhost:5173';

app.use(cors({ origin: allowedOrigin }));
app.use(express.json({ limit: '1mb' }));

const uploadTempDir = path.join(__dirname, '..', 'uploads', 'temp');
const dataDir = path.join(__dirname, 'data');
const willsDbPath = path.join(dataDir, 'wills.json');

const upload = multer({
    dest: uploadTempDir,
    limits: {
        files: 20,
        fileSize: 10 * 1024 * 1024
    }
});

function ensureDirectory(directory) {
    if (!fs.existsSync(directory)) {
        fs.mkdirSync(directory, { recursive: true });
    }
}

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
    fs.writeFileSync(willsDbPath, JSON.stringify(wills, null, 2));
}

function normalizeAddress(address) {
    return typeof address === 'string' ? address.trim().toLowerCase() : '';
}

const simulateIPFSUpload = async (fileBuffer) => {
    const mockCid = crypto.randomBytes(16).toString('hex');
    return `ipfs://Qm${mockCid}MockHashForDigitalWillApp`;
};

ensureDirectory(uploadTempDir);

app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'willsys-document-api' });
});

app.post('/api/save-will', (req, res) => {
    const walletAddress = normalizeAddress(req.body.userAddress);

    if (!walletAddress) {
        return res.status(400).json({ success: false, error: 'userAddress is required' });
    }

    const wills = readWills();
    wills[walletAddress] = {
        ...req.body,
        userAddress: walletAddress,
        updatedAt: new Date().toISOString()
    };
    writeWills(wills);

    res.json({ success: true, will: wills[walletAddress] });
});

app.get('/api/get-will/:address', (req, res) => {
    const walletAddress = normalizeAddress(req.params.address);
    const wills = readWills();
    const will = wills[walletAddress];

    if (!will) {
        return res.status(404).json({ success: false, error: 'No saved will found for this wallet' });
    }

    res.json(will);
});

app.post('/api/upload-will-documents', upload.array('documents'), async (req, res) => {
    try {
        if (!req.files || req.files.length === 0) {
            return res.status(400).json({ success: false, error: "No documents uploaded" });
        }

        const processedDocuments = [];

        for (const file of req.files) {
            const fileBuffer = fs.readFileSync(file.path);

            const hashSum = crypto.createHash('sha256');
            hashSum.update(fileBuffer);
            const hexHash = hashSum.digest('hex');
            const bytes32Hash = `0x${hexHash}`;

            const storageUrl = await simulateIPFSUpload(fileBuffer);

            const [category, ...originalNameParts] = file.originalname.split('_');
            const originalName = originalNameParts.join('_') || file.originalname;

            processedDocuments.push({
                category: category,
                fileName: originalName,
                hash: bytes32Hash,
                storageUrl: storageUrl,
                sizeBytes: file.size
            });

            fs.unlinkSync(file.path);
        }

        res.json({ 
            success: true, 
            documents: processedDocuments,
            message: "Documents successfully hashed and stored."
        });

    } catch (error) {
        console.error("Document upload error:", error);
        res.status(500).json({ success: false, error: "Internal server error during document processing" });
    }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
    console.log(`Document Hashing API running on port ${PORT}`);
});
