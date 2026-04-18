const express = require("express");
const session = require("express-session");
const axios = require("axios");
const multer = require("multer");
const FormData = require("form-data");
const os = require("os");

const app = express();
const upload = multer();
const DEVICE_LIST = [
    "anil-iphone",
    "sunitha_android",
    "sunitha_office_android",
    "aditi_android",
    "anil_macbook",
    "sunitha_acer",
    "aditi_dell",
    "others_iphone",
    "others_android",
    "other_laptop"
];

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

const phones = [
    "anil-iphone",
    "sunitha_android",
    "aditi_android",
    "anil_macbook"
];

app.use(express.urlencoded({ extended: true }));
app.use(express.static("public"));

app.use(session({
    secret: "secret123",
    resave: false,
    saveUninitialized: true
}));

app.set("view engine", "ejs");

// LOGIN PAGE
app.get("/", (req, res) => res.render("login"));

// LOGIN
app.post("/login", async (req, res) => {
    try {
        const HOST = getLocalIP();

        const response = await axios.post(`http://${HOST}:3000/login`, req.body);

        req.session.token = response.data.token;
        req.session.user = req.body.username;

        res.redirect("/dashboard");

    } catch {
        res.send("Login failed");
    }
});

// DASHBOARD
app.get("/dashboard", async (req, res) => {

    const sortBy = req.query.sortBy || "datetime";

    if (!req.session.user) return res.redirect("/");

    try {
        const HOST = getLocalIP();

        // 📸 STEP 1: GET PHOTOS FIRST
        let photos = [];

        try {
            const photosResp = await axios.get(`http://${HOST}:3000/photos`, {
                headers: { Authorization: `Bearer ${req.session.token}` }
            });

            photos = photosResp.data || [];

        } catch (err) {
            console.log("Photos fetch failed");
        }

        // 📁 STEP 2: BUILD FOLDERS FROM PHOTOS
        const folders = {};

        photos.forEach(p => {
            if (!folders[p.phone]) folders[p.phone] = new Set();
            folders[p.phone].add(p.folder);
        });

        // convert Set → Array
        Object.keys(folders).forEach(k => {
            folders[k] = Array.from(folders[k]);
        });

        // 📱 STEP 3: PHONES FROM DATA
        const phones = Object.keys(folders);

        // 📊 SORT
        if (sortBy === "filename") {
            photos.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
        } else if (sortBy === "size") {
            photos.sort((a, b) => (a.size || 0) - (b.size || 0));
        } else {
            photos.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
        }

        res.render("dashboard", {
            phones: DEVICE_LIST,
            folders,
            photos,
            sortBy,
            token: req.session.token
        });

    } catch (err) {
        console.error("ERROR:", err.message);
        res.send("Error loading dashboard");
    }
});

// UPLOAD
app.post("/upload", upload.array("images"), async (req, res) => {
    try {
        const formData = new FormData();

        const phone = req.body.phone;
        if (!phone) return res.send("Phone missing");

        // ✅ ONLY ONCE
        formData.append("phone", phone);

        req.files.forEach(file => {
            formData.append("images", file.buffer, file.originalname);
        });

        const HOST = getLocalIP();

        await axios.post(`http://${HOST}:3000/upload`, formData, {
            headers: {
                Authorization: `Bearer ${req.session.token}`,
                ...formData.getHeaders()
            },
            maxContentLength: Infinity,
            maxBodyLength: Infinity
        });

        res.send("Upload success");

    } catch (err) {
        console.error(err.message);
        res.send("Upload failed");
    }
});

// START
const HOST = getLocalIP();
app.listen(4000, () => {
    console.log(`Frontend: http://${HOST}:4000`);
});