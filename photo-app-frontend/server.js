const express = require("express");
const session = require("express-session");
const axios = require("axios");
const multer = require("multer");
const FormData = require("form-data");
const os = require("os");

const app = express();
const upload = multer();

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
    if (!req.session.user) return res.redirect("/");

    try {
        const HOST = getLocalIP();

        const phones = [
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

        // ✅ get folders
        const foldersResp = await axios.get(`http://${HOST}:3000/folders`, {
            headers: { Authorization: `Bearer ${req.session.token}` }
        });

        const folders = foldersResp.data || {};

        // ✅ get photos (IMPORTANT FIX)
        let photos = [];
        try {
            const photosResp = await axios.get(`http://${HOST}:3000/photos`, {
                headers: { Authorization: `Bearer ${req.session.token}` }
            });
            photos = photosResp.data || [];
        } catch (err) {
            console.log("Photos fetch failed, continuing...");
        }

        // ✅ MUST PASS photos
        res.render("dashboard", {
            phones,
            folders,
            photos,   // 🔥 THIS FIXES YOUR ERROR
            token: req.session.token
        });

    } catch (err) {
        console.error("ERROR:", err.response?.data || err.message);
        res.send("Error loading dashboard");
    }
});

// UPLOAD
app.post("/upload", upload.array("images"), async (req, res) => {
    try {
        const formData = new FormData();

        const phone = req.body.phone; // ✅ IMPORTANT

        formData.append("phone", phone);

        req.files.forEach(file => {
            formData.append("images", file.buffer, file.originalname);
        });

        const HOST = getLocalIP();

        await axios.post(`http://${HOST}:3000/upload`, formData, {
            headers: {
                Authorization: `Bearer ${req.session.token}`,
                ...formData.getHeaders()
            }
        });

        res.send("Upload success");

    } catch (err) {
        console.error(err.response?.data || err.message);
        res.status(500).send("Upload failed");
    }
});

// START
const HOST = getLocalIP();
app.listen(4000, () => {
    console.log(`Frontend: http://${HOST}:4000`);
});