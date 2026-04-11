const express = require("express");
const session = require("express-session");
const axios = require("axios");
const multer = require("multer"); // ✅ ADD
const FormData = require("form-data"); // ✅ ADD

const app = express();
const upload = multer(); // memory storage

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

app.use(express.urlencoded({ extended: true }));
app.use(express.static("public"));

app.use(session({
    secret: "secret123",
    resave: false,
    saveUninitialized: true
}));

app.set("view engine", "ejs");

// Login page
app.get("/", (req, res) => {
    res.render("login");
});

// Login POST
app.post("/login", async (req, res) => {
    const { username, password } = req.body;

    try {
        const HOST = getLocalIP();

        const response = await axios.post(`http://${HOST}:3000/login`, {
            username,
            password
        });

        req.session.token = response.data.token;
        req.session.user = username;

        res.redirect("/dashboard");

    } catch (err) {
        console.error(err.response?.data || err.message);
        res.send("Login failed");
    }
});

// Dashboard
app.get("/dashboard", async (req, res) => {
    if (!req.session.user) return res.redirect("/");

    try {
        const HOST = getLocalIP();

        const response = await axios.get(`http://${HOST}:3000/photos`, {
            headers: {
                Authorization: `Bearer ${req.session.token}`
            }
        });

        res.render("dashboard", { 
            photos: response.data,
            token: req.session.token
        });

    } catch (err) {
        console.error("ERROR:", err.response?.data || err.message);
        res.send("Error loading photos");
    }
});


// ✅ NEW: MULTIPLE FILE UPLOAD ROUTE
app.post("/upload", upload.array("images"), async (req, res) => {
    try {
        const formData = new FormData();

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

        res.redirect("/dashboard");

    } catch (err) {
        console.error(err.response?.data || err.message);
        res.send("Upload failed");
    }
});

app.listen(4000, () => {
    const HOST = getLocalIP();
    console.log(`${HOST}`);
    console.log(`Frontend running at http://${HOST}:4000`);
    //console.log("Frontend running on http://${HOST}:4000");
});