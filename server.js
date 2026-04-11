const express = require('express');
const multer = require('multer');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const app = express();
app.use(cors());
app.use(express.json());

// 🔐 SECRET KEY (change this to something strong later)
require('dotenv').config();
const SECRET = process.env.SECRET;
console.log("SECRET:", process.env.SECRET);

// 👤 Temporary in-memory user storage
let users = [];

// 📂 SSD Storage Path (CHANGE THIS)
const uploadPath = "/Users/anilkumar/photo-storage";

const os = require("os");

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


// Create folder if not exists
if (!fs.existsSync(uploadPath)) {
    fs.mkdirSync(uploadPath, { recursive: true });
}

// 📦 Multer Storage Config
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadPath),
    filename: (req, file, cb) => {
        cb(null, Date.now() + "-" + file.originalname);
    }
});

const upload = multer({ storage });

// 🔐 AUTH MIDDLEWARE
function authMiddleware(req, res, next) {
    const authHeader = req.headers.authorization;

    if (!authHeader) {
        return res.status(401).send("No token provided");
    }

    const token = authHeader.split(" ")[1];

    try {
        const decoded = jwt.verify(token, SECRET);
        req.user = decoded;
        next();
    } catch (err) {
        res.status(401).send("Invalid token");
    }
}

// =======================
// 🔐 AUTH ROUTES
// =======================

// 📝 Register
app.post('/register', async (req, res) => {
    const { username, password } = req.body;

    if (!username || !password) {
        return res.status(400).send("Username & password required");
    }

    const existingUser = users.find(u => u.username === username);
    if (existingUser) {
        return res.status(400).send("User already exists");
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    users.push({
        username,
        password: hashedPassword
    });

    res.json({ message: "User registered successfully" });
});

// 🔑 Login
app.post('/login', async (req, res) => {
    const { username, password } = req.body;

    const user = users.find(u => u.username === username);
    if (!user) {
        return res.status(400).send("User not found");
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
        return res.status(400).send("Wrong password");
    }

    const token = jwt.sign({ username }, SECRET, { expiresIn: '7d' });

    res.json({ token });
});

// =======================
// 📸 PROTECTED ROUTES
// =======================

// 📤 Upload Photo (PROTECTED)
app.post("/upload", authMiddleware, upload.array("images", 10), (req, res) => {
    try {
        const files = req.files;
        const HOST = getLocalIP();
        const fileData = files.map(file => ({
            name: file.filename,
            url: `http://${HOST}:3000/images/${file.filename}`
        }));

        res.json({
            message: "Files uploaded successfully",
            files: fileData
        });

    } catch (err) {
        console.error(err);
        res.status(500).send("Upload failed");
    }
});

// 📷 Get Photos (PROTECTED)
app.get('/photos', authMiddleware, (req, res) => {
    const HOST = getLocalIP();

    fs.readdir(uploadPath, (err, files) => {
        if (err) return res.status(500).send("Error");

        const images = files
                    .filter(file => /\.(jpg|jpeg|png|gif|mp4|mov|avi|mkv)$/i.test(file)) // ✅ allow videos
                    .map(file => ({
                        name: file,
                        url: `http://${HOST}:3000/images/${file}`,
                        type: file.match(/\.(mp4|mov|avi|mkv)$/i) ? "video" : "image" // ✅ NEW
                    }));

        res.json(images);
    });
});

// 🖼️ Serve Images
app.use('/images', express.static(uploadPath));

// ✅ ADD HERE 👇
app.get('/download/:filename', (req, res) => {
    const filePath = path.join(uploadPath, req.params.filename);

    if (!fs.existsSync(filePath)) {
        return res.status(404).send("File not found");
    }

    res.download(filePath);
});

// 🚀 Start Server
const PORT = 3000;
app.listen(PORT, () => {
    const HOST = getLocalIP();
    console.log(`${HOST}`);
    console.log(`Server running at http://${HOST}:${PORT}`);
});