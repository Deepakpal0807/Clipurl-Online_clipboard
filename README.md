# ClipURL — Instant Online Clipboard with Predefined URLs

**ClipURL** is a full-stack online clipboard that lets you share text, code, Markdown, images, files, and links using memorable custom URLs (like `/team-notes`).

**Live Demo:** https://bit.ly/deepakpal00

## Features

### Works Without Login (Guest Mode)
- **Custom predefined URLs:** Claim any available slug (e.g. `/meeting-notes`) or roll a random one.
- **Text, Code & Markdown:** Up to 100,000 characters with live Markdown preview, syntax-friendly monospace mode, and one-click copy.
- **Auto-delete view limits:** Set **No view limit** or **`1`–`10` views**. A confirmation reveal gate prevents link previews (WhatsApp, Slack, Telegram) from burning a view, and the clip is atomically deleted from the server after the final view.
- **Auto-expiration:** Choose `1 hour`, `24 hours`, `7 days`, or `30 days`.
- **Mobile Extract bar:** Dedicated **Extract clip by code or URL** input on phones that accepts bare codes, `/slug`, `/raw/slug`, or full pasted URLs.
- **QR codes & raw links:** Share instantly across devices with downloadable PNG QR codes and direct `/raw/<slug>` URLs (disabled on view-limited clips).

### Unlocked With Google Sign-In
- **Files, images & media:** Drag-and-drop or paste (`Ctrl+V`) screenshots directly from your clipboard, with inline previews, lightbox, copy-image support, and audio/video players (up to **4 MB per file**, up to 10 items per clip).
- **Saved link cards:** Store structured bookmarks alongside notes and files.
- **Private clips & non-expiring URLs:** Toggle **Public link** vs. **Private**, or keep clips with `Never expires`.
- **My clips history:** Live-synced drawer with search, filters, edit, and delete controls.

## Tech Stack
- **Frontend:** React 19, Vite 7, Vanilla CSS (light & dark themes), `lucide-react`, `qrcode.react`
- **Backend:** Node.js 22, Express 5, Firebase Admin SDK
- **Database & Auth:** Firestore Enterprise (`clipurl-db`), Firebase Authentication (Google Sign-In)
- **Hosting:** Google Cloud Run (`asia-southeast1`)

## Architecture & Security Highlights
- **Dual write paths:** Signed-in users write directly to Firestore under strict least-privilege rules (`firestore.rules`), while guest text clips go through a rate-limited Express/Admin SDK endpoint (`POST /api/clips/guest`) using atomic create-only slug checks.
- **Atomic burn-after-N-views:** View-limited clips are blocked from direct client SDK reads and `/raw` bypasses; every view executes inside a Firestore transaction (`POST /api/clips/:slug/access`) that increments the counter and deletes the document on the final read.
- **Chunked binary storage:** Files up to 4 MB are split client-side into Base64 chunks (`337,500` bytes raw → `450,000` chars per doc) across `clipFiles` and deterministic `clipChunks/{fileId}_{index}` documents.
- **Hardened delivery:** `/raw` endpoints send `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox` (forcing attachment downloads for unsafe MIME types), and Markdown renders directly to React elements without `dangerouslySetInnerHTML`.

## Local Setup

> Requires Node.js 22+ and a Firebase/GCP project (with Application Default Credentials for backend `/api` and `/raw` routes).

```bash
# Install dependencies
npm install        # or: bun install

# Build the frontend
npm run build      # Windows PowerShell tip: npm.cmd run build

# Start the server
npm start          # runs on http://localhost:8080
```

For frontend development with hot reload:
```bash
npm run dev
```

## Project Structure
```text
├── server.js                  # Express 5 API, guest publishing, view-limit tx, /raw downloads
├── firestore.rules            # Least-privilege Firestore security rules
├── firebase-blueprint.json    # Firestore data model blueprint
├── index.html                 # HTML entry point
├── vite.config.js             # Vite config & local dev proxy
└── src/
    ├── App.jsx                # Routing, Composer/Viewer, Extract bar, Reveal gate
    ├── firebase.js            # Firebase Web SDK setup & structured error handling
    ├── index.css              # Design system & responsive light/dark styles
    ├── utils/clips.js         # Slug helpers, chunked uploads, batch updates, API clients
    └── components/            # AttachmentCard, Lightbox, MarkdownView, MyClipsDrawer, QrModal
```
