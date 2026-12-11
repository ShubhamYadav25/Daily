<div align="center">

<img src="daily-icon.png" alt="Daily logo" width="112">

# Daily.

*Plan beautifully. Think clearly. Done, daily.*

**Plan beautifully. Create fearlessly. Ship together.**

</div>

<div align="center">

A calm, elegant workspace for tasks, notes, planning and making —<br>
one board, one scratchpad, and a studio of tools, all on your device.

**[Live demo](https://daily-six-sand.vercel.app/)** · [Run it yourself](#run-daily) · [Shortcuts](#keyboard-shortcuts)

</div>

<div align="center">

✦ &nbsp;✦ &nbsp;✦

</div>

**Daily.** is a local-first productivity workspace. Your board, notes and tools live in
one quiet interface — no accounts, no noise, nothing uploaded unless you choose to sync.
Open it and plan the day; close it and everything is still there.

<div align="center">

<video src="demo.mp4" controls muted loop playsinline width="82%" aria-label="Daily demo video — a tour of every feature"></video>

**This is Daily.** *The launch film — 60 seconds, every section, with titles.*

0:00 Daily · 0:02 Plan beautifully · 0:06 Home · 0:10 Board · 0:14 Scratchpad · 0:18 Calendar · 0:22 Team · 0:25 Collaborate · 0:27 Image Editor · 0:31 Color Studio · 0:35 Typography · 0:39 Layout & Effects · 0:43 Every tool, one launcher · 0:47 Developer Toolkit · 0:51 PDF Editor · 0:55 Private by design

▶ [Watch the demo](demo.mp4)

</div>

---

## The experience

| Area | Highlights |
| --- | --- |
| **Home** | A greeting that knows the hour, today's focus, quick capture straight onto the board, weather and streaks — a calm start to the day. |
| **Board** | Columns that match your workflow, drag-and-drop and hold-to-move cards, priority, colors, timers, auto-delete, blockers, comments and reactions. |
| **Scratchpad** | A fast markdown notebook: tabs and templates, outline & tasks sidebar, find/replace, slash commands (`/card`, `/event`, `/timer`, `/todo`, `/table`), `[[wiki-links]]`, word goals, version history, comments, and one-click "send to board". |
| **Calendar & planner** | Month/week/agenda views, people filters, repeats and reminders — plus a planner that turns board cards into a time-blocked day, and a holidays section cached on-device. |
| **Voice** | Speak to create and move cards — "add *Buy milk* to Todo", hands-free from anywhere on the board. |

## Create

| Tool | Highlights |
| --- | --- |
| **Image Editor** | Film grain, VHS, halftone, glitch and mosaic effects; layers with blend modes, shapes and a pen tool; frames, collages, captions, gradients, shadows and brand kits; export PNG, SVG, PDF and PSD. |
| **PDF Editor** | Read and edit PDFs page by page — text, layout, annotations and exports, entirely in the browser. |
| **Color Studio** | Palettes from one base color, WCAG contrast checking, HEX/RGB/HSL/OKLCH/CMYK conversion with CSS & Tailwind output, gradients, image palette extraction, color-vision simulation. |
| **Typography** | Font pairings, type scales, fluid `clamp()` sizing and a side-by-side font tester. |
| **Layout & Effects** | Grid/flex playgrounds, spacing scales, shadows, glassmorphism, neumorphism, blobs, waves and seamless patterns — all emitting copyable CSS. |
| **Assets** | SVG optimizer, image compression, in-browser background removal, icon search, favicon/app-icon generation and device mockups. |
| **Design System** | Turn the generators into one system: tokens for color, type, spacing, radius and shadow — previewed in light and dark, exported as CSS, Tailwind, SCSS or W3C tokens. |

## Build

| Tool | Highlights |
| --- | --- |
| **Developer toolkit** | JSON prettifier with repair and diagnostics, XML formatter, YAML ↔ JSON, diff checker, regex tester with capture groups, SQL formatter for 15 dialects, API request tester with cURL import/export. |
| **Encoding & security** | Base64 / URL / HTML codecs, JWT decoding, MD5/SHA hashes, UUID/ULID and password generation, timestamp conversion. |
| **Fake data** | Bulk realistic test data (US/UK/India) or generate rows matching your own JSON Schema; export CSV/JSON. |
| **Case utilities** | Eleven naming styles, slugify, whitespace cleanup, dedupe/sort lines and chained pipelines with live stats. |
| **Diagrams, OCR & labels** | Visual diagrams, image-to-text, and ZPL label generation for printers. |

## Together

| Area | Highlights |
| --- | --- |
| **Live collaboration** | Host a shared board, invite by link, edit together in real time with named cursors, presence and follow-host views. |
| **Device Sync** | Merge boards from your own devices in a preview, review conflicts side by side, then commit the agreed board to every device — nothing changes until you confirm. |
| **File sharing** | Peer-to-peer transfers between browsers (WebRTC, SHA-256 verified, resumable) — files never touch a server. |
| **Retro & drawing** | Team retrospectives on shaped boards and a freehand sketch space. |
| **People — HR** | Anonymous surveys (engagement, pulse, exit, onboarding templates or your own) and anonymous polls with live results. No names, no emails, nothing leaves the device. |

## Private by design

- **Local first.** Boards, scratch tabs, events and history live in your browser's storage.
- **No account.** Room codes are access tokens — share them only with people you trust.
- **Sync is optional.** Device Sync and collaboration run through a small self-hosted relay; the relay merges records but never owns your content.
- **Back up freely.** Export the whole board (including scratch tabs) as JSON anytime; imports even repair malformed JSON.

---

## Run Daily

```powershell
git clone https://github.com/ShubhamYadav25/Daily.git
cd Daily
npm ci --prefix Backend
npm start --prefix Backend
```

Then open **http://localhost:8080** — the one backend serves the app, sync and
file sharing. Prefer no server? Open `index.html` directly; everything except
multi-device sync works from the local file. To install it like an app, use
**Tools → Install App** (or `U`) and add it to your home screen.

Test the self-hosted relay from another device by opening `http://<your-lan-ip>:8080`
on the same network, or deploy `Backend/` to a host such as Render and point the
app at its `wss://` address. For internet-facing sync, HTTPS/WSS is required.

---

## Keyboard shortcuts

Shortcuts work from Home and the board. Press `?` any time for the full guide,
`K` for the tools launcher, or `H` to replay the guided tour.

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| `N` | New card | `W` | New column |
| `/` | Search cards | `E` | Scratchpad |
| `D` | Drawing | `C` | Calendar |
| `S` | Device Sync | `Q` | Collaborate |
| `K` | Tools menu | `H` | Replay tour |
| `L` | Light/dark theme | `U` | Install app |
| `I` / `X` | Import / export board | `Esc` | Close / back |

Design and developer tools have their own number-row shortcuts (`1`–`9`, `0`, `-`, `=` and `.`) — see the in-app guide with `?`.

---

## Under the hood

| Layer | Choice |
| --- | --- |
| Interface | React + vanilla CSS, Lucide icons |
| State & sync | Custom operational-transform sync engine (`sync-engine.js`), causal records with manual conflict review |
| Realtime | WebSocket relay (`Backend/server.js`), WebRTC for file sharing |
| Storage | Local storage + IndexedDB on device; in-memory relay rooms |
| Tests | Node's built-in test runner — `node --test tests/` (sources in `src/`, tests in `tests/`) |

---

<div align="center">

✦ &nbsp;✦ &nbsp;✦

<img src="daily-icon.png" alt="" width="44">

**Daily.**

*Crafted for calm, focused work — plan the day, and make it yours.*

[Live demo](https://daily-six-sand.vercel.app/) · [Run it yourself](#run-daily)

</div>
