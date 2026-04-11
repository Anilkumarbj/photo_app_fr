// server.js
const express = require('express');
const multer = require('multer');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const app = express();
app.use(cors());
app.use(express.json());

// <-- set this to your SSD path:
const uploadPath = "/Users/anilkumar/photo-storage";

if (!fs.existsSync(uploadPath)) {
  fs.mkdirSync(uploadPath, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadPath),
  filename: (req, file, cb) => cb(null, Date.now() + "-" + file.originalname)
});

const upload = multer({ storage });

app.post('/upload', upload.single('photo'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file" });
  res.json({ message: "Uploaded", filename: req.file.filename });
});

app.get('/photos', (req, res) => {
  fs.readdir(uploadPath, (err, files) => {
    if (err) return res.status(500).json({ error: "read error" });
    const images = files.filter(f => /\.(jpg|jpeg|png|gif)$/i.test(f))
      .map(f => ({ name: f, url: `/images/${f}` }));
    res.json(images);
  });
});

app.use('/images', express.static(uploadPath));

const PORT = 3000;
app.listen(PORT, () => console.log(`Server on http://localhost:${PORT}`));


// auth additions (near top)
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const SECRET = "replace_this_with_a_strong_secret"; // change this

let users = []; // in-memory; for production use DB

app.post('/register', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).send("username+password required");
  if (users.find(u => u.username === username)) return res.status(400).send("user exists");
  const hashed = await bcrypt.hash(password, 10);
  users.push({ username, password: hashed });
  res.json({ message: "ok" });
});

app.post('/login', async (req, res) => {
  const { username, password } = req.body;
  const user = users.find(u => u.username === username);
  if (!user) return res.status(400).send("user not found");
  const ok = await bcrypt.compare(password, user.password);
  if (!ok) return res.status(400).send("incorrect");
  const token = jwt.sign({ username }, SECRET, { expiresIn: '7d' });
  res.json({ token });
});

// middleware to protect endpoints:
function authMiddleware(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).send("no auth");
  const parts = auth.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer') return res.status(401).send("bad auth");
  try {
    const payload = jwt.verify(parts[1], SECRET);
    req.user = payload;
    next();
  } catch (e) {
    res.status(401).send("invalid token");
  }
}