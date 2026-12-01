const express = require("express");
const Database = require("better-sqlite3");
const path = require("path");

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// ---------------------------------------------------------------------------
// Paths: ONE database file, used by every API route below.
// ---------------------------------------------------------------------------
const PROJECT_ROOT = path.join(__dirname, "..");
// Default: backend/wastewise.db. DB_PATH can point somewhere else (used by the experiment clone and tests).
const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, "wastewise.db");

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
// Fold any leftover write-ahead log into wastewise.db so the main file is complete.
db.pragma("wal_checkpoint(TRUNCATE)");

db.exec(`
  CREATE TABLE IF NOT EXISTS predictions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL,
    confidence REAL NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Messages sent from the Contact page (new table; existing tables/rows are untouched).
db.exec(`
  CREATE TABLE IF NOT EXISTS contact_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Migration (keeps all existing rows): add a per-prediction id so the same
// prediction can never be stored twice, e.g. on a retry or double request.
const columns = db.prepare("PRAGMA table_info(predictions)").all().map(c => c.name);
if (!columns.includes("client_id")) {
  db.exec("ALTER TABLE predictions ADD COLUMN client_id TEXT");
}
db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS idx_predictions_client_id
  ON predictions (client_id) WHERE client_id IS NOT NULL
`);

console.log(`Database: ${DB_PATH}`);
console.log(`Existing predictions: ${db.prepare("SELECT COUNT(*) AS n FROM predictions").get().n}`);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const CATEGORY_MAP = {
  wetwaste: "Wet Waste",
  drywaste: "Dry Waste",
  ewaste: "E-waste",
  electronicwaste: "E-waste",
  hazardouswaste: "Hazardous Waste"
};

const isLoopback = (addr) =>
  addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";

// CORS: only these exact origins may call the API from a browser.
//   - the backend's own address (the website served by `npm start`)
//   - VS Code Live Server (ports 5500-5502) on localhost / 127.0.0.1
// For a deployed site set ALLOWED_ORIGINS="https://my-site.example,https://www.my-site.example".
const allowedOrigins = new Set();
for (const host of ["localhost", "127.0.0.1"]) {
  for (const port of new Set([3000, 5500, 5501, 5502, PORT])) {
    allowedOrigins.add(`http://${host}:${port}`);
  }
}
(process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((o) => o.trim().replace(/\/$/, ""))
  .filter(Boolean)
  .forEach((o) => allowedOrigins.add(o));
const isAllowedOrigin = (origin) => allowedOrigins.has(origin);

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------
app.use("/api", (req, res, next) => {
  const origin = req.headers.origin;
  res.setHeader("Vary", "Origin");
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Max-Age", "600");
  } else if (origin) {
    console.warn(`CORS: origin not allowed: ${origin} (${req.method} ${req.originalUrl})`);
  }
  // API data must never come from a browser/proxy cache.
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

app.use(express.json({ limit: "20kb" }));

// Log every API request with its result.
app.use("/api", (req, res, next) => {
  const started = Date.now();
  res.on("finish", () => {
    console.log(`${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - started} ms)`);
  });
  next();
});

// Serve the website from the project root, but only website file types, and
// NEVER the backend folder (database + server code), backups, or node_modules.
const PUBLIC_EXT = new Set([".html", ".css", ".js", ".png", ".jpg", ".jpeg", ".gif", ".svg", ".ico", ".webp", ".woff", ".woff2"]);
const PRIVATE_DIRS = ["/backend", "/backups", "/node_modules", "/docs", "/.vscode", "/experiments"];
app.use((req, res, next) => {
  let p;
  try { p = decodeURIComponent(req.path).toLowerCase(); }
  catch (e) { return res.status(400).send("Bad request"); }
  const ext = path.extname(p);
  const isPrivateDir = PRIVATE_DIRS.some((d) => p === d || p.startsWith(d + "/"));
  if (isPrivateDir || /(^|\/)\./.test(p) || (ext && !PUBLIC_EXT.has(ext))) {
    return res.status(404).send("Not found");
  }
  next();
});
app.use(express.static(PROJECT_ROOT, { index: "index.html", dotfiles: "ignore" }));

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------
const insertPrediction = db.prepare(
  "INSERT INTO predictions (category, confidence, client_id) VALUES (?, ?, ?)"
);
const findByClientId = db.prepare(
  "SELECT id, category FROM predictions WHERE client_id = ?"
);

// Save one AI prediction (idempotent when predictionId is supplied).
app.post("/api/predictions", (req, res) => {
  const { category: rawCategory, confidence, predictionId } = req.body || {};

  const label = String(rawCategory || "").trim().toLowerCase().replace(/[^a-z]/g, "");
  const category = CATEGORY_MAP[label];

  if (!category) {
    return res.status(400).json({
      error: `Invalid waste category: ${String(rawCategory || "(empty)")}. Update the model label or category mapping.`
    });
  }

  if (typeof confidence !== "number" || !Number.isFinite(confidence) ||
      confidence < 0 || confidence > 1) {
    return res.status(400).json({ error: "Confidence must be a number from 0 to 1." });
  }

  let clientId = null;
  if (predictionId !== undefined && predictionId !== null) {
    if (typeof predictionId !== "string" || !/^[\w-]{8,80}$/.test(predictionId)) {
      return res.status(400).json({ error: "predictionId must be a string of 8-80 letters, digits, - or _." });
    }
    clientId = predictionId;
    const existing = findByClientId.get(clientId);
    if (existing) {
      console.log(`Duplicate save ignored for prediction ${clientId} (record #${existing.id}).`);
      return res.status(200).json({
        message: "Prediction was already saved.",
        id: existing.id,
        category: existing.category,
        duplicate: true
      });
    }
  }

  const result = insertPrediction.run(category, confidence, clientId);
  console.log(`Saved AI scan #${result.lastInsertRowid}: ${category} (${(confidence * 100).toFixed(1)}%)`);
  res.status(201).json({
    message: "Prediction saved.",
    id: Number(result.lastInsertRowid),
    category,
    duplicate: false
  });
});

// Dashboard summary: everything the page needs, read in one consistent snapshot.
const readDashboard = db.transaction(() => {
  const totals = db.prepare(`
    SELECT COUNT(*) AS totalScans,
           ROUND(AVG(confidence) * 100, 1) AS averageConfidence
    FROM predictions
  `).get();

  const categories = db.prepare(`
    SELECT category,
           COUNT(*) AS count,
           ROUND(AVG(confidence) * 100, 1) AS averageConfidence
    FROM predictions
    GROUP BY category
    ORDER BY count DESC, category ASC
  `).all();

  const recent = db.prepare(`
    SELECT id, category, ROUND(confidence * 100, 1) AS confidencePercent,
           created_at AS createdAt
    FROM predictions
    ORDER BY id DESC
    LIMIT 10
  `).all();

  return {
    totalScans: totals.totalScans,
    averageConfidence: totals.totalScans > 0 ? totals.averageConfidence : null,
    topCategory: categories.length ? categories[0].category : null,
    categories,
    recent
  };
});

app.get("/api/dashboard", (req, res) => {
  try {
    res.json(readDashboard());
  } catch (error) {
    console.error("Dashboard query failed:", error);
    res.status(500).json({ error: "Could not read dashboard data." });
  }
});

// Delete ALL saved predictions. Local machine only (there is no login system).
app.delete("/api/predictions", (req, res) => {
  if (!isLoopback(req.socket.remoteAddress)) {
    console.warn(`Rejected DELETE /api/predictions from ${req.socket.remoteAddress}`);
    return res.status(403).json({ error: "History can only be deleted from the computer running WasteWise." });
  }
  const origin = req.headers.origin;
  if (origin && !isAllowedOrigin(origin)) {
    console.warn(`Rejected DELETE /api/predictions from origin ${origin}`);
    return res.status(403).json({ error: "Request origin is not allowed." });
  }

  try {
    const deleteAll = db.transaction(() => {
      const changes = db.prepare("DELETE FROM predictions").run().changes;
      // Restart record numbering at #1 for the now-empty history.
      db.prepare("DELETE FROM sqlite_sequence WHERE name = 'predictions'").run();
      return changes;
    });
    const deletedCount = deleteAll();
    db.pragma("wal_checkpoint(TRUNCATE)");
    const remaining = db.prepare("SELECT COUNT(*) AS n FROM predictions").get().n;

    console.log(`Deleted ${deletedCount} prediction record(s); ${remaining} remaining in ${DB_PATH}`);
    res.json({
      success: true,
      message: "All prediction history deleted successfully.",
      deletedCount,
      remaining
    });
  } catch (error) {
    console.error("Delete history failed:", error);
    res.status(500).json({ success: false, error: "Could not delete prediction history." });
  }
});

// Contact form: validated on the server too (never trust the browser).
const contactHits = new Map(); // ip -> [timestamps]; max 5 messages per minute per address
const insertContact = db.prepare(
  "INSERT INTO contact_messages (name, email, subject, message) VALUES (?, ?, ?, ?)"
);

app.post("/api/contact", (req, res) => {
  const now = Date.now();
  const hits = (contactHits.get(req.ip) || []).filter((t) => now - t < 60000);
  if (hits.length >= 5) {
    return res.status(429).json({ error: "Too many messages. Please wait a minute and try again." });
  }

  const body = req.body || {};
  const clean = (v) => (typeof v === "string" ? v.trim() : "");
  const name = clean(body.name), email = clean(body.email);
  const subject = clean(body.subject), message = clean(body.message);

  const errors = {};
  if (name.length < 2 || name.length > 80) errors.name = "Enter your name (2 to 80 characters).";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) errors.email = "Enter a valid email address, e.g. name@example.com.";
  if (subject.length < 3 || subject.length > 120) errors.subject = "Enter a subject (3 to 120 characters).";
  if (message.length < 10 || message.length > 2000) errors.message = "Write a message of 10 to 2000 characters.";
  if (Object.keys(errors).length) {
    return res.status(400).json({ error: "Please fix the highlighted fields.", errors });
  }

  try {
    const result = insertContact.run(name, email, subject, message);
    hits.push(now);
    contactHits.set(req.ip, hits);
    console.log(`Saved contact message #${result.lastInsertRowid} from ${email}`);
    res.status(201).json({ message: "Message saved.", id: Number(result.lastInsertRowid) });
  } catch (error) {
    console.error("Saving contact message failed:", error);
    res.status(500).json({ error: "Could not save your message. Please try again." });
  }
});

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", service: "wastewise" });
});

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------
app.use("/api", (req, res) => {
  res.status(404).json({ error: `No such API route: ${req.method} ${req.originalUrl}` });
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.type === "entity.parse.failed" || err.status === 400) {
    console.warn(`Bad request on ${req.method} ${req.originalUrl}: ${err.message}`);
    return res.status(400).json({ error: "Request body is not valid JSON." });
  }
  console.error(`Error handling ${req.method} ${req.originalUrl}:`, err);
  res.status(500).json({ error: "Internal server error." });
});

const server = app.listen(PORT, () => {
  console.log(`WasteWise running at http://localhost:${PORT}`);
  console.log(`Allowed browser origins: ${[...allowedOrigins].join(", ")}`);
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use. Close the other WasteWise window (or program) and try again.`);
  } else {
    console.error("Server error:", error);
  }
  process.exit(1);
});

function shutdown() {
  server.close(() => {
    try { db.close(); } catch (e) { console.error("Closing database failed:", e); }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
