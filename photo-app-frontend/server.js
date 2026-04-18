const express = require("express");
const session = require("express-session");
const axios = require("axios");
const multer = require("multer");
const FormData = require("form-data");
const os = require("os");

const app = express();
const upload = multer();

// ✅ DEVICE LIST (keep as before)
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

// 🌐 GET LOCAL IP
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

app.use(express.urlencoded({ extended: true }));
app.use(express.static("public"));

app.use(session({
    secret: "secret123",
    resave: false,
    saveUninitialized: true
}));

app.set("view engine", "ejs");


// ================= LOGIN =================

// LOGIN PAGE
app.get("/", (req, res) => {
    console.log("➡ Opening login page");
    res.render("login");
});

// LOGIN
app.post("/login", async (req, res) => {
    try {
        const HOST = getLocalIP();

        console.log("➡ LOGIN REQUEST to backend:", HOST);

        const response = await axios.post(`http://${HOST}:3000/login`, req.body);

        req.session.token = response.data.token;
        req.session.user = req.body.username;

        console.log("✅ LOGIN SUCCESS");
        console.log("User:", req.body.username);
        console.log("Token:", req.session.token);

        res.redirect("/dashboard");

    } catch (err) {
        console.log("❌ LOGIN FAILED");

        if (err.response) {
            console.log("Status:", err.response.status);
            console.log("Data:", err.response.data);
        } else {
            console.log("Error:", err.message);
        }

        res.send("Login failed");
    }
});


// ================= DASHBOARD =================

app.get("/dashboard", async (req, res) => {

    const sortBy = req.query.sortBy || "datetime";

    if (!req.session.user) {
        console.log("❌ No session → redirecting to login");
        return res.redirect("/");
    }

    try {
        const HOST = getLocalIP();

        console.log("➡ DASHBOARD LOAD");
        console.log("Calling /photos on:", HOST);
        console.log("Using token:", req.session.token);

        let photos = [];

        // 📸 FETCH PHOTOS
        try {
            const photosResp = await axios.get(`http://${HOST}:3000/photos`, {
                headers: { Authorization: `Bearer ${req.session.token}` },
                timeout: 10000
            });

            photos = photosResp.data || [];

            console.log("✅ Photos fetched:", photos.length);

        } catch (err) {
            console.log("❌ Photos fetch failed");

            if (err.response) {
                console.log("Status:", err.response.status);
                console.log("Data:", err.response.data);
            } else {
                console.log("Error:", err.message);
            }

            console.log("Token used:", req.session.token);
        }

        // 📁 BUILD FOLDERS
        const folders = {};

        photos.forEach(p => {
            if (!folders[p.phone]) folders[p.phone] = new Set();
            folders[p.phone].add(p.folder);
        });

        Object.keys(folders).forEach(k => {
            folders[k] = Array.from(folders[k]);
        });

        // 📊 SORT
        if (sortBy === "filename") {
            photos.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
        } else if (sortBy === "size") {
            photos.sort((a, b) => (a.size || 0) - (b.size || 0));
        } else {
            photos.sort((a, b) =>
                new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
            );
        }

        console.log("📁 Folders built:", Object.keys(folders).length);

        res.render("dashboard", {
            phones: DEVICE_LIST,   // ✅ KEEP OLD BEHAVIOR
            folders,
            photos,
            sortBy,
            token: req.session.token
        });

    } catch (err) {
        console.error("❌ DASHBOARD ERROR:", err.message);
        res.send("Error loading dashboard");
    }
});


// ================= UPLOAD =================

app.post("/upload", upload.array("images"), async (req, res) => {
    try {
        const formData = new FormData();

        const phone = req.body.phone;

        if (!phone) {
            console.log("❌ Upload failed: phone missing");
            return res.send("Phone missing");
        }

        console.log("➡ Upload started");
        console.log("Phone:", phone);
        console.log("Files:", req.files.length);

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

        console.log("✅ Upload success");

        res.send("Upload success");

    } catch (err) {
        console.log("❌ Upload failed");

        if (err.response) {
            console.log("Status:", err.response.status);
            console.log("Data:", err.response.data);
        } else {
            console.log("Error:", err.message);
        }

        res.send("Upload failed");
    }
});


// ================= START =================

const HOST = getLocalIP();

app.listen(4000, () => {
    console.log(`Frontend running at http://${HOST}:4000`);
});