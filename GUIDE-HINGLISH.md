# WasteWise – Live Server, Backend aur Backup (Hinglish guide)

## 1. Pehle ye samjho: Live Server kya karta hai?

| Cheez | Kaam | Address |
|---|---|---|
| **Live Server** (VS Code) | Sirf HTML/CSS/JS **dikhata** hai (frontend). Database ya API nahi chalata. | `http://127.0.0.1:5500` |
| **Backend** (`npm start`) | Database (SQLite) + API (`/api/predictions`, `/api/dashboard`...) | `http://localhost:3000` |

Isliye Live Server akela kaafi nahi hai. **Dono chahiye**: backend alag terminal me chalu, aur page Live Server se ya seedha `http://localhost:3000` se khol sakte ho.
`.bat` file sirf ek shortcut hai jo backend chalu karti hai. `.bat` hata do to backend apne aap nahi chalega, `npm start` se chalana padega.

## 2. Backend chalane ke steps (VS Code terminal)

1. VS Code me project folder kholo (jisme `index.html` aur `package.json` hai).
2. `Terminal -> New Terminal`.
3. **Pehli baar sirf**: `npm run setup` (packages install hote hain).
4. `npm start`
5. Terminal me ye dikhna chahiye: `WasteWise running at http://localhost:3000`. **Ye terminal band mat karo.**
6. Ab Live Server se page kholo (Go Live) ya browser me `http://localhost:3000` kholo.

Useful commands (project folder se):

| Command | Kya karta hai |
|---|---|
| `npm start` | Backend chalu |
| `npm run dev` | Backend chalu + code badalne par restart |
| `npm run backup` | Database ka safe backup |
| `npm run export` | Predictions + contact messages ki CSV (Excel me khulti hai) |

Shortcut: VS Code me `Ctrl+Shift+P` -> *Tasks: Run Task* -> **Start WasteWise backend**.

Agar backend band hai to har page par laal banner dikhega: "WasteWise backend is not running" – `npm start` chalao, banner apne aap hat jata hai.

## 3. Live Server me page baar-baar reload hota tha – kyun?

Live Server **koi bhi file badalne par page reload** kar deta hai. Har scan par database file (`wastewise.db`, `-wal`, `-shm`) badalti hai, to AI page reload ho jata tha aur "saved" message gayab. Fix: `.vscode/settings.json` me `liveServer.settings.ignoreFiles` (patterns `**/backend/**`, `**/*.db` ...). 

Dhyaan do: patterns `**/` se shuru hone chahiye (`backend/**` akela kaam **nahi** karta – maine real live-server se test kiya). Setting badalne ke baad Live Server band karke dobara "Go Live" karo.
Note: maine real `live-server` package se test kiya; VS Code ka extension khud sandbox me nahi chala sakta, to apne PC par ek baar test zaroor karna (section 5).

## 4. Backup aur restore

**Kabhi single copy par kaam mat karo.**

Backup lena: backend band ho ya chalu, dono me chalta hai:
```
npm run backup
```
Naya file banta hai `backups/wastewise-YYYY-MM-DD_HH-MM-SS_UTC.db`. Purana backup kabhi overwrite nahi hota. Script row count aur integrity check karti hai.

Restore (purana data wapas):
1. Backend band karo (terminal me `Ctrl+C`).
2. **Pehle current `backend/wastewise.db` ka copy kahin rakh lo.**
3. purane `backend/wastewise.db-wal` aur `backend/wastewise.db-shm` files delete karo.
4. Backup file ko `backend/` me copy karke naam `wastewise.db` rakho.
5. `npm start`.

Asli database ka ek snapshot `backups/original-before-livefix-2026-10-30/` me rakha hai (checksums `SHA256SUMS.txt` me). Isme `.db`, `.db-wal`, `.db-shm` **teeno saath** copy karo, nahi to kuch rows nahi dikhenge.

## 5. Test karne ka tareeka (har baar)

1. `npm start` chalao. 2. Live Server se `ai.html` kholo.
3. **Upload test**: ek photo choose karo -> "Identify Waste" -> neeche "Scan saved to history" dikhna chahiye. Page reload **nahi** hona chahiye.
4. **Camera test**: Camera -> Start Camera -> permission Allow -> "Capture & Identify" -> "Scan saved to history".
5. `dashboard.html` kholo -> "Refresh Data": Total Scans 1 se badhe, category count badle, Recent Predictions me sabse upar naya scan.
6. Ek scan ek hi baar save hota hai (double click karne par bhi).
7. Backend band karke `ai.html` par scan karo -> clear error: "NOT saved ... run npm start".

(Sandbox me ye sab Chromium + real `live-server` + fake camera se automatic test kiye gaye: 30 checks pass. Real Teachable Machine model sandbox se reachable nahi tha, isliye uska predict stub tha. Asli model tumhare internet par chalega.)

## 6. SQLite local vs hosted DB vs backup vs GET/POST

- **Local SQLite** (abhi): data tumhare PC ki ek file `backend/wastewise.db` me hai. Sirf tumhare computer par. Simple, free, project ke liye theek.
- **Hosted DB** (jaise PostgreSQL/Supabase): data kisi server par hota hai, internet se sab users dekh sakte hain. Deploy karte waqt chahiye; login/password, security aur `PRODUCTION_API_BASE` (`config.js`) set karna padta hai.
- **Downloadable backup**: sirf ek copy (`npm run backup` / `npm run export`). Ye database ka replacement nahi, bas safety hai.
- **GET** = data padhna (`GET /api/dashboard`). **POST** = naya data bhejna (`POST /api/predictions`, `POST /api/contact`). **DELETE** = delete (`DELETE /api/predictions`, sirf isi computer se allowed).

Maine **public export API nahi banayi**: bina login ke koi bhi database download kar leta. Agar kabhi chahiye to ek `GET /api/admin/export` banao jo `Authorization: Bearer <ADMIN_TOKEN>` (environment variable) maange aur sirf CSV de – database file kabhi expose na karo.

## 7. Contact form

`contact.html` ab backend me save karta hai (table `contact_messages`). Naam 2+, email valid, subject 3+, message 10+ characters; galti par field ke neeche laal message. Ek IP se 1 minute me 5 se zyada message par "too many" error.
Messages dekhne ke liye: `npm run export` (messages ki CSV banegi).
