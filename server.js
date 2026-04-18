const express = require('express');
const multer = require('multer');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require("crypto");
const os = require("os");

require('dotenv').config();

// 🚀 CACHE
let photosCache = null;
let cacheTime = 0;
const CACHE_TTL = 60 * 1000; // 1 minute (adjust if needed)

const app = express();
app.use(cors());
app.use(express.json({ limit: "10gb" }));
app.use(express.urlencoded({ limit: "10gb", extended: true }));

const SECRET = process.env.SECRET || "my_secret";

// 📂 STORAGE
const uploadPath = "/Users/anilkumar/photo-storage";
const tempPath = path.join(uploadPath, "temp");
const indexFile = path.join(uploadPath, "fileIndex.json");
const logFile = path.join(uploadPath, "upload.log");

console.log("RUNNING FILE:", __filename);

// ensure dirs
[uploadPath, tempPath].forEach(p => {
    if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
});

// ensure index
if (!fs.existsSync(indexFile)) {
    fs.writeFileSync(indexFile, JSON.stringify({}, null, 2));
}

// ensure log file
if (!fs.existsSync(logFile)) {
    fs.writeFileSync(logFile, "=== LOG START ===\n");
}

function scanPhotos() {
    log("📸 Scanning filesystem...");

    const HOST = getLocalIP();
    let result = [];

    const phones = fs.readdirSync(uploadPath);

    phones.forEach(phone => {

        if (phone.startsWith(".")) return;

        const phonePath = path.join(uploadPath, phone);
        if (!fs.statSync(phonePath).isDirectory()) return;

        fs.readdirSync(phonePath).forEach(date => {

            if (date.startsWith(".")) return;

            const datePath = path.join(phonePath, date);
            if (!fs.statSync(datePath).isDirectory()) return;

            fs.readdirSync(datePath).forEach(sub => {

                if (sub.startsWith(".")) return;

                const subPath = path.join(datePath, sub);
                if (!fs.statSync(subPath).isDirectory()) return;

                fs.readdirSync(subPath).forEach(file => {

                    if (file.startsWith(".")) return;

                    const filePath = path.join(subPath, file);

                    try {
                        const stat = fs.statSync(filePath);
                        if (!stat.isFile()) return;

                        result.push({
                            name: file,
                            phone,
                            folder: date,
                            sub,
                            size: stat.size,
                            createdAt: stat.mtime,
                            type: sub,
                            url: `http://${HOST}:3000/media/${phone}/${date}/${sub}/${file}`
                        });

                    } catch (err) {
                        log("❌ File read error: " + filePath);
                    }
                });
            });
        });
    });

    log(`✅ Scan complete: ${result.length} files`);
    return result;
}

// 📝 LOG FUNCTION
function log(message) {
    const msg = `[${new Date().toISOString()}] ${message}`;
    console.log(msg);
    try {
        fs.appendFileSync(logFile, msg + "\n");
    } catch (err) {
        console.error("LOG WRITE FAILED:", err.message);
    }
}

// 📝 helpers
function getLocalIP() {
    const nets = os.networkInterfaces();
    for (let name of Object.keys(nets)) {
        for (let iface of nets[name]) {
            if (iface.family === "IPv4" && !iface.internal) return iface.address;
        }
    }
    return "localhost";
}

function loadIndex() {
    return JSON.parse(fs.readFileSync(indexFile));
}

function saveIndex(data) {
    fs.writeFileSync(indexFile, JSON.stringify(data, null, 2));
}

// 🔑 FAST HASH
function getPartialHash(filePath) {
    const stats = fs.statSync(filePath);
    const fd = fs.openSync(filePath, 'r');

    const chunk = 1024 * 1024;
    const startBuf = Buffer.alloc(chunk);
    const endBuf = Buffer.alloc(chunk);

    fs.readSync(fd, startBuf, 0, chunk, 0);
    fs.readSync(fd, endBuf, 0, chunk, Math.max(0, stats.size - chunk));
    fs.closeSync(fd);

    return crypto.createHash("md5")
        .update(startBuf)
        .update(endBuf)
        .update(String(stats.size))
        .digest("hex");
}

// 📦 multer
const upload = multer({
    dest: tempPath,
    limits: { fileSize: 10 * 1024 * 1024 * 1024 }
});

// 🔐 auth
let users = [];

function auth(req, res, next) {
    const token = req.headers.authorization?.split(" ")[1];
    if (!token) {
        console.log("❌ NO TOKEN RECEIVED");
        return res.status(401).send("No token");
    }

    try {
        req.user = jwt.verify(token, SECRET);
        console.log("✅ TOKEN VALID:", req.user.username);
        next();
    } catch (err) {
        console.log("❌ INVALID TOKEN:", err.message);
        res.status(401).send("Invalid token");
    }

    try {
        req.user = jwt.verify(token, SECRET);
        next();
    } catch {
        res.status(401).send("Invalid token");
    }
}

// ================= AUTH =================

app.post('/register', async (req, res) => {
    const { username, password } = req.body;

    if (users.find(u => u.username === username)) {
        log(`Register failed: ${username} already exists`);
        return res.send("User exists");
    }

    users.push({
        username,
        password: await bcrypt.hash(password, 10)
    });

    log(`User registered: ${username}`);
    res.send("Registered");
});

app.post('/login', async (req, res) => {
    const user = users.find(u => u.username === req.body.username);
    if (!user) {
        log(`Login failed: user not found`);
        return res.send("User not found");
    }

    const ok = await bcrypt.compare(req.body.password, user.password);
    if (!ok) {
        log(`Login failed: wrong password`);
        return res.send("Wrong password");
    }

    log(`Login success: ${user.username}`);
    res.json({ token: jwt.sign({ username: user.username }, SECRET) });
});

// ================= UPLOAD =================

app.post("/upload", auth, upload.array("images", 1000), async (req, res) => {
    try {
        log("===== UPLOAD START =====");

        let phone = req.body.phone;
        if (Array.isArray(phone)) phone = phone[0];
        if (!phone) return res.send("Phone required");

        let index = loadIndex();
        if (!index[phone]) index[phone] = {};

        let uploaded = 0;
        let skipped = 0;
        let failed = 0;

        for (const file of req.files) {

            try {
                const original = file.originalname || `file_${Date.now()}`;

                const clean = original
                    .replace(/\s+/g, "_")
                    .replace(/[^a-zA-Z0-9._-]/g, "");

                log(`Processing: ${clean}`);

                const hash = getPartialHash(file.path);

                // DUPLICATE
                if (index[phone][hash]) {
                    skipped++;
                    fs.unlinkSync(file.path);
                    log(`SKIPPED (duplicate): ${clean}`);
                    continue;
                }

                const date = new Date().toISOString().split("T")[0];

                let sub = "others";
                if (file.mimetype.startsWith("image")) sub = "images";
                else if (file.mimetype.startsWith("video")) sub = "videos";
                else if (file.mimetype.startsWith("audio")) sub = "audio";

                const dir = path.join(uploadPath, phone, date, sub);
                fs.mkdirSync(dir, { recursive: true });

                const finalPath = path.join(dir, clean);

                await new Promise((resv, rej) => {
                    fs.createReadStream(file.path)
                        .pipe(fs.createWriteStream(finalPath))
                        .on("finish", resv)
                        .on("error", rej);
                });

                index[phone][hash] = finalPath;
                uploaded++;

                fs.unlinkSync(file.path);

                log(`UPLOADED: ${clean}`);

            } catch (err) {
                failed++;
                log(`FAILED: ${file.originalname} | ${err.message}`);

                try { fs.unlinkSync(file.path); } catch {}
            }
        }

        saveIndex(index);

        // 🔄 Update cache after upload
        if (photosCache) {
            log("🔄 Updating cache after upload");

            req.files.forEach(file => {
                try {
                    const clean = file.originalname.replace(/\s+/g, "_");
                    const date = new Date().toISOString().split("T")[0];

                    let sub = "others";
                    if (file.mimetype.startsWith("image")) sub = "images";
                    else if (file.mimetype.startsWith("video")) sub = "videos";
                    else if (file.mimetype.startsWith("audio")) sub = "audio";

                    photosCache.push({
                        name: clean,
                        phone,
                        folder: date,
                        sub,
                        size: file.size || 0,
                        createdAt: new Date(),
                        type: sub,
                        url: `http://${getLocalIP()}:3000/media/${phone}/${date}/${sub}/${clean}`
                    });

                } catch (err) {
                    log("⚠ Cache update failed");
                }
            });

            cacheTime = Date.now();
        }

        log(`===== UPLOAD SUMMARY =====`);
        log(`Uploaded: ${uploaded}`);
        log(`Skipped (duplicate): ${skipped}`);
        log(`Failed: ${failed}`);
        log(`==========================`);

        res.json({ uploaded, skipped, failed });

    } catch (err) {
        log(`FATAL ERROR: ${err.message}`);
        res.status(500).send("Upload error");
    }
});

// ================= MEDIA =================

app.get("/media/:phone/:folder/:sub/:file", (req, res) => {

    const filePath = path.join(uploadPath,
        req.params.phone,
        req.params.folder,
        req.params.sub,
        req.params.file
    );

    if (!fs.existsSync(filePath)) {
        log(`MEDIA NOT FOUND: ${filePath}`);
        return res.status(404).send("Not found");
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const range = req.headers.range;

    const ext = path.extname(filePath).toLowerCase();

    let contentType = "application/octet-stream";
    if (ext === ".mp4") contentType = "video/mp4";
    else if (ext === ".mov") contentType = "video/quicktime";
    else if (ext === ".jpg" || ext === ".jpeg") contentType = "image/jpeg";
    else if (ext === ".png") contentType = "image/png";

    if (range) {
        const parts = range.replace(/bytes=/, "").split("-");
        const start = parseInt(parts[0]);
        const end = parts[1] ? parseInt(parts[1]) : fileSize - 1;

        res.writeHead(206, {
            "Content-Range": `bytes ${start}-${end}/${fileSize}`,
            "Accept-Ranges": "bytes",
            "Content-Length": end - start + 1,
            "Content-Type": contentType
        });

        fs.createReadStream(filePath, { start, end }).pipe(res);
    } else {
        res.writeHead(200, {
            "Content-Length": fileSize,
            "Content-Type": contentType
        });

        fs.createReadStream(filePath).pipe(res);
    }
});

// ================= PHOTOS API (REQUIRED) =================

app.get('/photos', auth, (req, res) => {
    try {
        log("📸 Fetching photos...");

        const now = Date.now();

        // ✅ 1. RETURN CACHE if valid
        if (photosCache && (now - cacheTime < CACHE_TTL)) {
            log("⚡ Serving photos from cache");
            return res.json(photosCache);
        }

        log("🔄 Cache miss → scanning filesystem");

        const HOST = getLocalIP();
        let result = [];

        const phones = fs.readdirSync(uploadPath);

        phones.forEach(phone => {

            if (phone.startsWith(".")) return;

            const phonePath = path.join(uploadPath, phone);
            if (!fs.statSync(phonePath).isDirectory()) return;

            fs.readdirSync(phonePath).forEach(date => {

                if (date.startsWith(".")) return;

                const datePath = path.join(phonePath, date);
                if (!fs.statSync(datePath).isDirectory()) return;

                fs.readdirSync(datePath).forEach(sub => {

                    if (sub.startsWith(".")) return;

                    const subPath = path.join(datePath, sub);
                    if (!fs.statSync(subPath).isDirectory()) return;

                    fs.readdirSync(subPath).forEach(file => {

                        if (file.startsWith(".")) return;

                        const filePath = path.join(subPath, file);

                        try {
                            const stat = fs.statSync(filePath);
                            if (!stat.isFile()) return;

                            result.push({
                                name: file,
                                phone,
                                folder: date,
                                sub,
                                size: stat.size,
                                createdAt: stat.mtime,
                                type: sub,
                                url: `http://${HOST}:3000/media/${phone}/${date}/${sub}/${file}`
                            });

                        } catch (err) {
                            log("❌ File read error: " + filePath);
                        }
                    });
                });
            });
        });

        log(`✅ Photos returned: ${result.length}`);
        // ✅ 2. SAVE TO CACHE
        photosCache = result;
        cacheTime = now;
        res.json(result);

    } catch (err) {
        log("❌ PHOTOS ERROR: " + err.message);
        res.json([]);
    }
});

app.get('/refresh-cache', (req, res) => {
    photosCache = null;
    res.send("Cache cleared");
});

// ================= START =================

const HOST = getLocalIP();
app.listen(3000, () => {
    log(`Backend running at http://${HOST}:3000`);
});