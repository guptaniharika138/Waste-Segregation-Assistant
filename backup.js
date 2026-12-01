"use strict";
/*
 * Safe backup of the WasteWise SQLite database.
 *   npm run backup            (from the project folder or the backend folder)
 *
 * - Uses SQLite's own online-backup API, so the copy is consistent even while the
 *   server is running and even if recent data is still in the -wal file.
 * - NEVER overwrites anything: every backup gets a new time-stamped file name in
 *   <project>/backups/ and the original database is only read, never changed.
 * - Verifies the copy (integrity check + row counts + SHA-256) before saying "done".
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const Database = require("better-sqlite3");

const SOURCE = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, "..", "wastewise.db");
const OUT_DIR = process.env.BACKUP_DIR
  ? path.resolve(process.env.BACKUP_DIR)
  : path.join(__dirname, "..", "..", "backups");

function fail(message) {
  console.error("\nBACKUP FAILED: " + message);
  process.exit(1);
}

function counts(file) {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const integrity = db.pragma("integrity_check", { simple: true });
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map((t) => t.name);
    const rows = {};
    tables.forEach((t) => { rows[t] = db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get().n; });
    return { integrity, rows };
  } finally {
    db.close();
  }
}

(async () => {
  if (!fs.existsSync(SOURCE)) fail(`Database not found: ${SOURCE}`);
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const stamp = new Date().toISOString().slice(0, 19).replace("T", "_").replace(/:/g, "-") + "_UTC";
  let dest = path.join(OUT_DIR, `wastewise-${stamp}.db`);
  for (let n = 2; fs.existsSync(dest); n++) dest = path.join(OUT_DIR, `wastewise-${stamp}-${n}.db`);

  const before = counts(SOURCE);
  const src = new Database(SOURCE, { readonly: true, fileMustExist: true });
  try {
    await src.backup(dest);
  } catch (error) {
    try { fs.unlinkSync(dest); } catch (e) { /* nothing to clean */ }
    fail(error.message);
  } finally {
    src.close();
  }

  // The backup is a plain, self-contained file: switch the COPY (never the original) out of WAL mode
  // so no -wal/-shm helper files are created next to it.
  const copy = new Database(dest, { fileMustExist: true });
  try { copy.pragma("journal_mode = DELETE"); } finally { copy.close(); }

  const after = counts(dest);
  const same = JSON.stringify(before.rows) === JSON.stringify(after.rows);
  if (after.integrity !== "ok" || !same) {
    fail(`The copy did not verify (integrity: ${after.integrity}, rows: ${JSON.stringify(after.rows)} vs ${JSON.stringify(before.rows)}). The original was not touched.`);
  }

  const sha = crypto.createHash("sha256").update(fs.readFileSync(dest)).digest("hex");
  console.log("Backup created and verified.");
  console.log("  Original : " + SOURCE + " (not modified)");
  console.log("  Backup   : " + dest);
  console.log("  Size     : " + fs.statSync(dest).size + " bytes");
  console.log("  Rows     : " + JSON.stringify(after.rows));
  console.log("  Integrity: " + after.integrity);
  console.log("  SHA-256  : " + sha);
})();
