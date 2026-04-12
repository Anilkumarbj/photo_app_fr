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
app.use(express.json());

const SECRET = process.env.SECRET || "my_secret";

// 📂 STORAGE PATH
const uploadPath = "/Users/anilkumar/photo-storage";

// 📁 Ensure base folder exists
if (!fs.existsSync(uploadPath)) {
    fs.mkdirSync(uploadPath, { recursive: true });
}

// 🔍 Get Local IP
function getLocalIP() {
    const interfaces = os.networkInterfaces();
    for (let name of Object.keys(interfaces)) {
        for (let iface of interfaces[name]) {
            if (iface.family === "IPv4" && !iface.internal) {
                return iface.address;
            }
        }
    }
    return "localhost";
}

// 👤 TEMP USERS
let users = [];

// 📦 MULTER (memory storage for hashing)
const upload = multer({ storage: multer.memoryStorage() });

// 📁 HASH INDEX
const indexFile = path.join(uploadPath, "fileIndex.json");

function loadIndex() {
    if (!fs.existsSync(indexFile)) return {};
    return JSON.parse(fs.readFileSync(indexFile));
}

function saveIndex(data) {
    fs.writeFileSync(indexFile, JSON.stringify(data, null, 2));
}

function getFileHash(buffer) {
    return crypto.createHash("md5").update(buffer).digest("hex");
}

// 🔐 AUTH MIDDLEWARE
function authMiddleware(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader) return res.status(401).send("No token");

    const token = authHeader.split(" ")[1];

    try {
        const decoded = jwt.verify(token, SECRET);
        req.user = decoded;
        next();
    } catch {
        res.status(401).send("Invalid token");
    }
}

// ================= AUTH =================

// REGISTER
app.post('/register', async (req, res) => {
    const { username, password } = req.body;

    if (users.find(u => u.username === username)) {
        return res.status(400).send("User exists");
    }

    const hash = await bcrypt.hash(password, 10);
    users.push({ username, password: hash });

    res.json({ message: "Registered" });
});

// LOGIN
app.post('/login', async (req, res) => {
    const { username, password } = req.body;

    const user = users.find(u => u.username === username);
    if (!user) return res.status(400).send("User not found");

    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(400).send("Wrong password");

    const token = jwt.sign({ username }, SECRET);
    res.json({ token });
});

// ================= UPLOAD =================

app.post("/upload", authMiddleware, upload.array("images", 1000), (req, res) => {
    try {
        const phone = req.body.phone;
        console.log("Phone:", phone);

        if (!phone) return res.status(400).send("Phone required");

        const date = new Date().toISOString().split("T")[0];
        const targetDir = path.join(uploadPath, phone, date);

        fs.mkdirSync(targetDir, { recursive: true });

        let fileIndex = loadIndex();

        let uploaded = 0;
        let skipped = 0;

        req.files.forEach(file => {
            if (!file || !file.buffer) return;

            const hash = getFileHash(file.buffer);

            if (fileIndex[hash]) {
                skipped++;
                return;
            }

            const filePath = path.join(targetDir, file.originalname);
            fs.writeFileSync(filePath, file.buffer);

            fileIndex[hash] = filePath;
            uploaded++;
        });

        saveIndex(fileIndex);

        res.json({ message: `Uploaded: ${uploaded}, Skipped: ${skipped}` });

    } catch (err) {
        console.error(err);
        res.status(500).send("Upload error");
    }
});

// ================= FOLDERS =================

app.get('/folders', authMiddleware, (req, res) => {
    const result = {};

    if (!fs.existsSync(uploadPath)) return res.json(result);

    fs.readdirSync(uploadPath).forEach(phone => {
        const phonePath = path.join(uploadPath, phone);
        if (fs.lstatSync(phonePath).isDirectory()) {
            result[phone] = fs.readdirSync(phonePath);
        }
    });

    res.json(result);
});

// ================= PHOTOS =================

app.get('/photos', authMiddleware, (req, res) => {
    const HOST = getLocalIP();

    let result = [];

    const phones = fs.readdirSync(uploadPath);

    phones.forEach(phone => {
        const phonePath = path.join(uploadPath, phone);

        if (!fs.statSync(phonePath).isDirectory()) return;

        const folders = fs.readdirSync(phonePath);

        folders.forEach(folder => {
            const folderPath = path.join(phonePath, folder);

            if (!fs.statSync(folderPath).isDirectory()) return;

            const files = fs.readdirSync(folderPath);

            files.forEach(file => {
                if (!/\.(jpg|jpeg|png|gif|mp4|mov|avi|mkv)$/i.test(file)) return;

                result.push({
                    name: file,
                    phone: phone,       // ✅ IMPORTANT
                    folder: folder,     // ✅ IMPORTANT
                    type: file.match(/\.(mp4|mov|avi|mkv)$/i) ? "video" : "image",
                    url: `http://${HOST}:3000/images/${phone}/${folder}/${file}`
                });
            });
        });
    });

    console.log("Photos API returning:", result.length, "files");

    res.json(result);
});

// ================= STATIC =================
console.log("uploadPath ",uploadPath);
app.use('/images', express.static(uploadPath));

// ================= DOWNLOAD =================

app.get('/download/:phone/:date/:file', (req, res) => {
    const filePath = path.join(uploadPath, req.params.phone, req.params.date, req.params.file);

    if (!fs.existsSync(filePath)) return res.status(404).send("Not found");

    res.download(filePath);
});

// ================= START =================

const PORT = 3000;
const HOST = getLocalIP();

app.listen(PORT, () => {
    console.log(`Backend running at http://${HOST}:${PORT}`);
});