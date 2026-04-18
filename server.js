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

// 📝 LOG FUNCTION (IMPORTANT)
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
    if (!token) return res.status(401).send("No token");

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
        log(`Register failed: ${username} exists`);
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
        log("Login failed: user not found");
        return res.send("User not found");
    }

    const ok = await bcrypt.compare(req.body.password, user.password);
    if (!ok) {
        log("Login failed: wrong password");
        return res.send("Wrong password");
    }

    log(`Login success: ${user.username}`);
    res.json({ token: jwt.sign({ username: user.username }, SECRET) });
});

// ================= UPLOAD =================

app.post("/upload", auth, upload.array("images", 1000), async (req, res) => {
    try {
        log("===== Upload Started =====");

        let phone = req.body.phone;
        if (Array.isArray(phone)) phone = phone[0];

        if (!phone) {
            log("Phone missing");
            return res.send("Phone required");
        }

        log(`Phone: ${phone}`);
        log(`Files received: ${req.files.length}`);

        let index = loadIndex();
        if (!index[phone]) index[phone] = {};

        let uploaded = 0;
        let skipped = 0;

        for (const file of req.files) {
            try {
                const raw = file.originalname || `file_${Date.now()}`;

                // 🔥 CLEAN NAME
                let clean = raw
                    .replace(/\s+/g, "_")
                    .replace(/[^a-zA-Z0-9._-]/g, "");

                const ext = path.extname(clean);
                let base = path.basename(clean, ext);

                if (base.length > 100) {
                    base = base.substring(0, 100);
                }

                clean = base + ext;

                log(`Processing: ${clean}`);

                const hash = getPartialHash(file.path);

                // ✅ PER DEVICE CHECK
                if (index[phone][hash]) {
                    skipped++;
                    fs.unlinkSync(file.path);
                    log(`Skipped duplicate: ${clean}`);
                    continue;
                }

                const date = new Date().toISOString().split("T")[0];

                let sub = "others";
                if (file.mimetype.startsWith("image")) sub = "images";
                else if (file.mimetype.startsWith("video")) sub = "videos";
                else if (file.mimetype.startsWith("audio")) sub = "audio";

                const dir = path.join(uploadPath, phone, date, sub);
                fs.mkdirSync(dir, { recursive: true });

                let finalPath = path.join(dir, clean);

                let i = 1;
                while (fs.existsSync(finalPath)) {
                    finalPath = path.join(dir, `${base}_${i}${ext}`);
                    i++;
                }

                log(`Saving to: ${finalPath}`);

                await new Promise((resv, rej) => {
                    fs.createReadStream(file.path)
                        .pipe(fs.createWriteStream(finalPath))
                        .on("finish", resv)
                        .on("error", rej);
                });

                index[phone][hash] = finalPath;

                uploaded++;
                fs.unlinkSync(file.path);

                log(`Uploaded: ${clean}`);

            } catch (err) {
                log(`ERROR file: ${file.originalname} | ${err.message}`);
            }
        }

        saveIndex(index);

        log(`Upload complete → Uploaded=${uploaded}, Skipped=${skipped}`);

        res.json({ uploaded, skipped });

    } catch (err) {
        log(`FATAL ERROR: ${err.message}`);
        res.status(500).send("Upload error");
    }
});

// ================= PHOTOS =================

app.get('/photos', auth, (req, res) => {
    try {
        log("Fetching photos...");

        const HOST = getLocalIP();
        let result = [];

        fs.readdirSync(uploadPath).forEach(phone => {

            if (phone === "temp") return; // ✅ FIX

            const phonePath = path.join(uploadPath, phone);

            if (!fs.statSync(phonePath).isDirectory()) return;

            log(`Scanning device: ${phone}`);

            fs.readdirSync(phonePath).forEach(date => {
                const dPath = path.join(phonePath, date);

                if (!fs.statSync(dPath).isDirectory()) return;

                fs.readdirSync(dPath).forEach(sub => {
                    const sPath = path.join(dPath, sub);

                    if (!fs.statSync(sPath).isDirectory()) return;

                    fs.readdirSync(sPath).forEach(file => {
                        const fPath = path.join(sPath, file);

                        try {
                            const stat = fs.statSync(fPath);

                            result.push({
                                name: file,
                                phone,
                                folder: date,
                                sub,
                                size: stat.size,
                                createdAt: stat.mtime,
                                type: sub,
                                url: `http://${HOST}:3000/images/${phone}/${date}/${sub}/${file}`
                            });

                        } catch (err) {
                            log(`File read error: ${fPath}`);
                        }
                    });
                });
            });
        });

        log(`Photos returned: ${result.length}`);

        res.json(result);

    } catch (err) {
        log(`PHOTOS ERROR: ${err.message}`);
        res.json([]);
    }
});

// ================= STATIC =================

app.use('/images', express.static(uploadPath));

// ================= START =================

const HOST = getLocalIP();
app.listen(3000, () => {
    log(`Backend running at http://${HOST}:3000`);
    log(`Log file: ${logFile}`);
});