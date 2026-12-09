# Daily. 📅

> A clean, minimal, and powerful space for your daily workflow and team collaboration.

Instead of scattering plans, tasks, updates, and notes across multiple platforms — **keep everything in one place**. Daily. is your all-in-one productivity hub, designed for simplicity without sacrificing power.

---

## ✨ What is Daily.?

Daily. is a lightweight yet feature-rich productivity and daily tracking application that adapts to your needs:

- 📝 **Personal Daily Diary** – Capture thoughts, reflections, and daily insights
- ✅ **Task & Work Tracker** – Organize and manage your to-do list with ease
- 📌 **Planning Board** – Visualize your week, sprint, or project in one glance
- 🚧 **Blocker Tracker** – Flag and monitor obstacles that need resolution
- 📊 **Progress Manager** – Track what you've accomplished and stay motivated
- 👥 **Team Collaboration Space** – Work together in real-time with your team

Whether you're a **solo entrepreneur**, **student**, **freelancer**, or **team lead** — Daily. keeps you organized without the clutter.

### 🧭 Navigation: Home, Project Management & full-screen features

The app opens on an **empty Home screen** (more home widgets may come later). Use the header to move around:

- **Home** (house button, top-left) — returns to the empty home screen from anywhere.
- **Project Management** (first header section) — **Board**, New card, New column and Search. Clicking **Board** is how you reach your board; the board is no longer the start screen.
- **Every other feature fills the main area** instead of opening a floating pop-up. Opening another feature replaces the current one in the same area; the previous feature is closed from view (its work stays put in this tab if you reopen it — closing a panel with its **×** button discards it, after confirmation in the editors/File Sharing).
- **Pop-ups are only for small jobs now**: new/edit card, new column, quick-move, Device Sync / Collaborate setup, conflict review, shortcuts, confirmations, alerts, toasts and the tour.
- **Escape** closes the current feature/dialog and returns to Home or the board, whichever you came from. Keyboard shortcuts work from Home and the board (not while a feature or dialog is open).
- **Responsive shell**: the header is icon-only at every size (hover/focus shows each section's name, as before); tablet and phone use a compact header (Home · Project Management · Scratch Pad · Features). Features use a bottom-sheet menu on phones, and every feature view stretches to the full main area at any width.

---

## 🚀 Core Features

### 📋 **Board & Card Management**
- **Intuitive Drag & Drop Workflow** – Move cards between columns effortlessly
- **Quick Move** - Use a card's arrow button, then click a destination column to move it instantly to that column's end. Exact-position controls remain available for cards and unlocked columns; drag-and-drop still works.
- **Custom Status Columns** – Create columns that match your workflow perfectly
- **Rich Card Details** – Add descriptions, attachments, comments, and metadata to cards
- **Priority & Urgency Levels** – Highlight important tasks at a glance
- **Auto Task Aging** – Automatically track how long tasks have been pending

### 📝 **Content & Formatting**
- **Markdown Notes Support** – Write formatted notes with full markdown syntax
- **Scratch Tabs** - Open Scratch Pad (E), use **+** for a blank tab or a template (daily journal, meeting notes, trip plan…), and rename or delete added tabs. Pin, duplicate, drag-reorder and close-other tabs from the tab actions; reopen a just-closed tab from the History button. The original **Scratch** tab keeps existing notes. Use the sidebar button to switch between top and vertical tabs. The outline button adds a headings/open-tasks/backlinks sidebar and split preview scrolls with the editor.
- **Scratch Editor Powers** - Ctrl+F find (highlighted in preview) and Ctrl+H replace with case/regex toggles; type `/` for slash commands (`/todo`, `/table`, `/card Title`, `/event Title`, `/timer 25 Focus`) and ⤴ Card to send the selection or unchecked tasks to the board; `[[Tab Name]]` wiki-links jump between tabs; download a tab as Markdown, import or drop `.md`/`.txt` files as tabs; spellcheck, text-size, word-goal, and focus/typewriter mode controls. Scratch tabs are included in board JSON export/import and Device Sync.
- **Optional Line Numbers** - Toggle the numbered-list button in Scratch Pad to show a scrolling left gutter. Numbered editing uses unwrapped lines so each number matches one text line; turn it off to restore wrapping.
- **Image Upload & Text Recognition** – Convert images to text with integrated OCR
- **Creative Image Editor** – Add film grain, light leaks, dust/scratches, VHS glitch, halftone, mosaic, and pixelate effects; stamp dates, place stickers, and apply Polaroid, film-strip, phone, or photobooth frames. Build grid collages, split panoramas, use wallpaper presets, add meme captions, and blur backgrounds with a paint brush mask.
- **Pro Design Tools** – A Layers panel with rename, lock, hide, reorder, group, opacity, and blend modes; align/distribute and match-size; shapes and a pen tool; linear/radial multi-stop gradients; shadow, glow, stroke, and clipping masks; curved and per-word styled text with Google Fonts search; eyedropper, swatches, image palettes, HEX/RGB/HSL input, and a WCAG contrast checker; artboard presets for Instagram, YouTube, LinkedIn, and A4; rulers, grid, guides, and smart snapping; 1x/2x/3x, transparent PNG, SVG, PDF, and PSD import/export; version history, autosave, and a reusable brand kit. Option controls apply immediately and undo as a single step.
- **Creator Tools** – Safe-zone overlays for Reels, Stories, YouTube, and TikTok; frame grab from video; Story/Reel templates, quote cards, countdowns, and polls; trending neon, outline, karaoke, sticker, and gradient text; quick progress, follow, subscribe, arrow, and link-in-bio overlays; carousel duplicate-and-edit; batch watermark and ZIP export; aspect-ratio switching; and preset sharing by link or QR code.
- **Base64 Converter** – Encode/decode data directly in the app
- **Diff Checker** – Compare text versions and track changes
- **Drawing Board** – Sketch ideas and visualize concepts
- **JSON Prettifier** – Format and validate JSON with one click; collapsible tree view with coloured keys and expand/collapse controls
- **XML Formatter** – Format, validate, minify XML locally; colour-matched open/close tags with expandable sections for large documents
- **YAML ↔ JSON** – Convert in either direction with multi-document YAML, flow/block styles, a colourful collapsible JSON tree, and colour-highlighted YAML output
- **Regex Tester** – Highlight matches, inspect capture groups, toggle flags and preview replacements
- **SQL Formatter** – Dialect-aware formatting for 15 SQL engines with keyword casing, indentation, and colour-highlighted output
- **API Request Tester** – Send HTTP requests and inspect status, headers, timing and response payloads; generate a cURL command from the current request or import one to fill URL, method, headers, auth, body and timeout
- **Case & String Utilities** — Convert between 11 naming styles, slugify, trim/clean whitespace, dedupe and sort lines, and chain operations in a pipeline with live text statistics
- **Encoding & Security** — Encode/decode Base64, URL and HTML, decode JWT header/payload/expiry locally, generate MD5, SHA-1 and SHA-256 hashes, create UUID/ULID identifiers, passwords and secrets, and convert Unix timestamps to readable dates in any time zone
- **Fake Test Data Generator** (Developer, shortcut `.`) — Generate realistic fake names, emails, phone numbers, addresses, companies and job titles in bulk (US, UK or Indian locales), plus Luhn-valid test credit card numbers with type, expiry and CVV. Pick fields and up to 10,000 rows, optionally set a seed for reproducible data, preview in a table or as JSON/CSV, then copy or download the full dataset. Or switch to **Custom schema** mode: paste a JSON Schema or sample JSON and generate rows in exactly that structure (nested objects/arrays, enums, formats, bounds, patterns, `$ref`s) — JSON export preserves the shape, CSV flattens it. Generated locally; card numbers are test numbers only
- **Color Tools** (Design, shortcut `8`) — Palette generator from one base colour with complementary/analogous/triadic harmonies and a 50–900 design-system scale; WCAG AA/AAA contrast checker with a nearest passing colour suggestion; HEX/RGB/HSL/OKLCH/CMYK converter with copy-as-CSS-variables and Tailwind config; palette extraction from an uploaded image; protanopia/deuteranopia/tritanopia vision simulator for palettes, sample designs and images; and a linear/radial/mesh gradient builder with CSS output and presets. All colour work runs locally.
- **Typography Tools** (Design, shortcut `9`) — Font pairing finder with curated Google Fonts heading/body combinations, mood filters, a shuffle generator, and live preview with your own text; type scale generator (base size × ratio presets from 1.125 to 1.618 or custom, in px/rem with per-step line-height recommendations and copyable CSS); fluid type calculator producing CSS `clamp()` values with a viewport simulator; and a font tester comparing up to six fonts side by side across weights and sizes. Google Fonts load on demand and previews fall back to system fonts offline.
- **Layout & Spacing** (Design, shortcut `0`) — Grid and flexbox playground with visual controls (tracks including auto-fit minmax, alignment, direction, wrap, gap) that output clean copyable CSS; spacing/8-pt system generator from any base unit with px/rem scale, visual bars, CSS-variable and Tailwind exports; a searchable reference of device viewport sizes, social media image sizes and aspect ratios; and a responsive previewer rendering a sample design or any URL at phone, tablet and desktop widths at once (some sites block embedding and appear blank).
- **Visual Effects** (Design, shortcut `-`) — Layered realistic box-shadow generator with soft and elevation presets plus a per-layer editor (offset, blur, spread, colour, alpha, inset) on light/dark backdrops; border-radius generator (linked or per-corner, pill/arch/leaf presets); glassmorphism generator (tint, backdrop blur/saturate, border, radius, shadow); neumorphism generator with light-direction-aware raised/pressed shadows tinted from the surface colour; blob and wave SVG shape makers with presets, SVG and CSS-background copy; and a seamless pattern generator (dots, grid, stripes, noise) outputting CSS backgrounds or SVG tiles.
- **Assets & Images** (Design, shortcut `=`) — SVG optimizer/editor (strip comments/metadata/editor attributes, round numbers, recolour icons or individual colours, size/download stats); image compressor & converter (PNG/JPG/WebP/AVIF, quality + resize, before/after slider); background remover running 100% in-browser — instant edge flood-fill for uniform backdrops or an on-device AI subject cutout; icon search across Lucide, Heroicons and Phosphor with copy as SVG or a React component; favicon/app-icon generator producing every size, a multi-resolution .ico and manifest/head snippets; and a mockup generator dropping screenshots into phone, laptop or browser frames with gradient backdrops and PNG export.
- **Design System Studio** (Design) — Turn the separate design generators into one system: pick a base colour and harmony (primary/secondary/accent roles, 50–900 primary scale and neutral ramp are derived for you), a heading/body font pairing, spacing base, radius style and shadow depth; preview a landing hero, dashboard and mobile screen in light and dark from the same tokens; run WCAG AA contrast checks on the key pairs; export production tokens as CSS variables, a Tailwind config, SCSS variables or W3C design-tokens JSON; and save named brand kits on this device to re-apply anytime. Runs locally — webfonts load on demand and fall back offline.

### 🎨 **Design & UX**
- **Minimal & Distraction-Free Design** – Focus on what matters
- **Responsive Board Layout** – Adapts perfectly to desktop, tablet, and mobile, with a dedicated compact mobile pass (single-row header, standard type scale, smaller cards/fields/icons). Your opening screen is remembered: Daily. can start on the calm Home screen or straight on your Board — toggle “Opens with …” on Home or “Start with Board/Home” in the Tools menu.
- **Mobile-Friendly Forms & Navigation** – Full functionality on small screens
- **Adaptive Tool Panels** – UI adjusts to your device and preferences
- **Consistent [Lucide Icons](https://lucide.dev/)** – Beautiful, accessible, MIT-licensed icons
- **Dark/Light Theme Toggle** – Easy on the eyes, day or night

### ⌨️ **Productivity Shortcuts**
- **Keyboard Shortcuts & Command Palette** – Navigate and execute actions lightning-fast
- **Interactive Feature Tour** – Guided walkthrough on first use (desktop, tablet, mobile)
- **Replay Tour Anytime** – Learn features at your own pace
- **Tools Menu Launcher** – Access all features from one place
- **Global Search** – Find cards across your entire board instantly

### 🔄 **Sync & Collaboration**
- **Multi-Device Sync** – Your board stays in sync across all devices
- **Automatic Additive Merges** – Changes combine intelligently without data loss
- **Shared Conflict Review** – Resolve conflicts transparently with your team
- **Real-Time Collaborative Editing** – Multiple users editing cards simultaneously
- **Live Presence Indicators** – See who's working on what, right now
- **Follow-Host Card View** – Stay on the same page as your team lead
- **Multi-Person Editing** – Edit the same card together seamlessly
- **Host & Invite System** – Free self-hosted collaborative boards
- **Synced Scratch Tabs** - Tab names and content participate in Device Sync conflict review/final commits and live collaboration. Personal Scratch tabs are restored when leaving a shared board. Tab layout and line-number preferences stay local.

### 📦 **Data & Reliability**
- **Peer-to-Peer File Sharing** - Tools -> File Sharing (Y) opens a draggable, resizable panel like the PDF and image editors. Recipients accept files, and saved progress is reused after rejoining.
- **Local Storage Support** – Your data stays on your device when offline
- **JSON Import/Export** – Backup and migrate your boards anytime
- **Scratch Backups** - JSON exports include Scratch text and all tabs. Older board-only JSON imports remain supported and leave existing Scratch notes untouched.
- **JSON Syntax Repair** – Automatic recovery of malformed JSON data
- **Partial Recovery** – Unresolved text preserved in recovery reports
- **JSON Diagnostics** – Source locations, fix hints, and detailed warnings
- **Duplicate Key Detection** – Warnings for data integrity issues
- **Integer Precision Loss Detection** – Catch numerical data problems early
- **Intelligent Path Escape Warnings** – Prevent data structure corruption

### 🎯 **Additional Features**
- **Time Machine History** – Review and revert changes from the past
- **Team Calendar** (shortcut `C`) — Month, Week and Agenda views of your events with a team sidebar: filter by person (you + live collaborators) and category, search, and see upcoming events. Events support all-day scheduling, locations, categories/colours, reminders, daily/weekly/monthly/yearly repeats with an optional end date, owner + invited attendees, drag-to-reschedule in Month view, and click-an-hour-slot creation in Week view. The **Planner** view turns board cards into a time-blocked day: a task tray (focus-timer, blocked, stale and high-priority cards first), drag tasks onto the timeline to create linked blocks, one-click auto-plan (9–17 with a lunch break), and an end-of-day review that completes the board card, undoes it, or moves the block to tomorrow. The Time Machine tab keeps full snapshot history and restore. Events stay on this device. A **Holidays & Festivals** section (collapsed by default; India/IST by default, or any country from the dropdown) fetches free, no-key holiday calendars only when expanded, then **caches them as JSON on-device for 30 days** (manual Refresh available) — Tallyfy (201 countries) with Nager.Date fallback, plus HolidayExplore/Caldays/Indian-festival supplements and bundled fixed-date observances for India — shows holidays right on the Month/Week grids, and can add any holiday to your calendar in one click.
- **AI Assistants Tool** – Get smart suggestions and assistance
- **Diagram Generator** – Create visual representations of your ideas
- **ZPL Code Generator** – Generate printer labels directly
- **Task Comments** – Collaborate on individual cards with threaded comments
- **Built-in Timers** – Track time spent on tasks
- **Push Notifications** – Never miss important updates
- **Progressive Web App** – Install as an app on your device
- **Accessibility First** – Labeled tools and accessible action names throughout

---

## 💡 Why Choose Daily.?

In a world of bloated productivity tools, Daily. stands out:

✅ **Simple, Not Simple-Minded** – All the power you need, none of the complexity  
✅ **Privacy-First** – Your data stays local by default; sync is optional  
✅ **No Account Required** – Start immediately, no sign-up friction  
✅ **Free & Self-Hosted** – Run it yourself or use our Vercel deployment  
✅ **Collaborative** – Team features without the enterprise bloat  
✅ **Mobile Native** – Full-featured experience on every device  
✅ **Zero Learning Curve** – Intuitive design that feels natural from day one  

---

## 🛠 Tech Stack

Built with modern, lightweight technologies:

| Layer | Technology |
| --- | --- |
| **Frontend** | React + Vanilla CSS |
| **State & Sync** | Custom Sync Engine (Operational Transform Protocol) |
| **Collaboration** | WebSocket (Real-time multiplayer) |
| **Storage** | LocalStorage + Optional Relay Server |
| **Deployment** | Vercel (Frontend) + Render (Relay Server) |
| **Testing** | Node.js Built-in Test Runner |
| **Package Manager** | npm |

### Backend Dependencies
- **ws** (^8.21.0) – WebSocket server for real-time sync
- **diff** (^9.0.0) – Text diffing engine for conflict resolution

### Peer-to-peer file sharing

Open **Tools -> File Sharing** or press **Y**. Start the updated backend:

```powershell
Set-Location Backend
node server.js
```

That single process serves the Daily app, board sync, file-sharing connections
and file-sharing settings. No separate worker server or frontend process is
needed. `npm start` runs the same command.

**Render settings**

- Root Directory: `Backend`
- Build Command: `npm ci`
- Start Command: `node server.js`

Render provides `PORT`; the server uses it automatically and otherwise defaults
to 8080. Deploy the updated repository, including the frontend files in its
root. Use your Render service's HTTPS address to open Daily and its matching
`wss://` address if the frontend is hosted elsewhere. Optional TURN is the only
separate service, needed for networks that block direct connections.

**Try it locally**

1. From the repository root, run `Set-Location Backend`, then `node server.js`.
   If dependencies have not been installed, run `npm ci` first.
2. Open `http://localhost:8080` in Chrome or Edge. Use **Tools -> File Sharing**
   or **Y**, enter a name, and choose **Create room**.
3. Copy the invitation and open it in another browser (for example, Edge when
   sending from Chrome), or a fresh tab rather than a duplicated tab. Enter a
   different name and choose **Join / rejoin**.
4. On the first page, choose a file. On the second, choose **Accept / resume**.
   When it finishes, choose **Save file**.
5. To check resume, start a larger file, then pause or disconnect the receiver
   partway through. Reopen/rejoin with the same invitation and accept again.
   If you reopen the sender too, choose the original file again. Already-saved
   progress should be reused.

Keep the terminal running while trying this. Two different browsers are best
for testing independent devices, since tabs in the same browser share received
files and storage. For a phone, do not use the PC's `localhost` link: it points
to the phone itself. Plain HTTP on your PC's LAN IP cannot receive large files;
use a trusted HTTPS address, such as the deployed Render service, on both devices.

Visit `http://localhost:8080/file-sharing.html`, create a room, and send the
complete invitation link privately to the other devices. Alternatively, use
the static frontend with the updated backend's `wss://` address. Internet and
mobile access require HTTPS/WSS; plain HTTP on a LAN IP is not a secure browser
context and cannot use the local filesystem APIs.

File Sharing uses the existing `FloatingPanel` with shared theme, inputs,
buttons, resize/maximize controls and saved panel position, just like the
editors. There is no iframe or popup. Closing an active sharing panel asks
for confirmation and stops its connections; reopen and rejoin to continue.
The invitation page uses the same interface and transfer engine.

Opening the downloaded `index.html` directly is supported for sending:
the worker is created from bundled local script text instead of loading a
`file://` worker URL, which browsers block. Receiving large files and durable
resume still require HTTP(S) because local `file://` pages do not have a
usable browser-private filesystem origin. The panel explains this in plain
language. Use `http://localhost:8080` for full local functionality, or HTTPS
for remote devices. Invitations created from a local file point to the
configured server's sharing page, not to a private local disk path.

- Up to eight devices can join. Selected files are offered to every connected
  device; recipients choose what to accept. Each receiver has independent
  progress. This is sender-to-many sharing, not a chunk-forwarding swarm.
- Uses native reliable, ordered WebRTC DataChannels and SHA-256, with no
  additional dependencies, paid SDK, cloud file storage, or compression.
  Already-compressed videos/archives are sent as binary without Base64.
- Logical chunks are 1 MiB; binary frames are at most 16 KiB and respect the
  negotiated message-size limit. Receiver requests cap outstanding chunks at
  four per peer. Sender buffering is separately bounded.
- Sources are fingerprinted in a worker before offering, using a chain of
  per-chunk SHA-256 hashes. The receiver verifies each chunk and then the
  whole-file chain. The sender checks chunks again before transmitting.
- Chunks are written as separate files in the origin-private filesystem.
  Each writable is closed before an IndexedDB checkpoint and acknowledgement.
  A restart revalidates checkpointed chunks, and damaged/missing chunks are
  requested again. IndexedDB progress updates are constant-sized, not full
  file manifests rewritten on every chunk.
- **Resume:** network reconnect automatically restores peer connections and
  file offers while the source tab remains open. Recipients click
  **Accept / resume** again. After a browser restart, rejoin using the same
  invitation and reselect the unchanged source files. No source file is
  uploaded or retained by the server. Browser site data, including chunk
  files, must still exist on the receiving device.
- **Save:** desktop browsers with a save-file picker stream verified chunks
  directly to a chosen destination. Other capable browsers prepare a
  disk-backed download requiring another full copy inside their storage quota;
  tap the download link afterwards. The page avoids a whole-file ArrayBuffer,
  but the browser/OS may impose its own download and memory limits.
- **Limits:** current implementation caps each source at 256 GiB and 100
  offered files. Actual limits are browser quota, free disk, network and OS
  behavior. Receiving requires OPFS, writable file handles, IndexedDB, workers,
  Web Locks (to prevent competing writes from different tabs) and Web Crypto
  in a secure context. Unsupported browsers show an error, not
  an in-memory GB-sized fallback. There is no guarantee of universal multi-GB
  mobile downloads, background transfer, or recovery after site-data eviction.
- Keep pages open and devices awake. A screen wake lock is requested where
  supported; it cannot prevent mobile OS suspension. Private browsing, clearing
  site data, changing frontend origin, or browser eviction can remove resume
  data. Delete local transfer data only after checking exported files.
- Rooms use a random 256-bit invitation capability, not guessable short codes.
  Signaling has size/rate limits and an eight-device room cap. Empty rooms
  expire after 24 hours; invitations can recreate a room after a server restart.
  Anyone holding the invitation can join, so do not publish it. TLS/WebRTC
  encryption does not protect against a compromised frontend/signaling server.
  For public deployment, also configure reverse-proxy connection/IP rate limits
  and prevent query-string credential logging.

#### Connectivity and cost

Direct WebRTC is preferred. A public Google STUN endpoint is used by default;
it assists connection discovery, does not store or relay file bytes, and has
no availability guarantee. Set `FILE_SHARE_STUN_URL` to use your own endpoint.
Restrictive NATs/firewalls may require TURN. Without TURN, connection failure
is shown explicitly.

Optional self-hosted coturn configuration:

```powershell
$env:FILE_SHARE_TURN_URLS = "turn:relay.example.com:3478?transport=udp,turns:relay.example.com:5349?transport=tcp"
$env:FILE_SHARE_TURN_SECRET = "<your-coturn-shared-secret>"
npm start
```

Configure coturn with `use-auth-secret`, the same `static-auth-secret`, a realm,
valid TLS certificates for `turns:`, and appropriate relay ports/firewall rules.
Keep the shared secret on the server, never in frontend files. The backend
issues temporary HMAC credentials via `/file-sharing-config`; it does not
expose the shared secret. Credentials are valid for one hour; rejoin refreshes
configuration. The interface distinguishes direct P2P from relayed connections.
TURN carries encrypted file bytes without storing files, but server bandwidth
and hosting are not inherently zero-cost. No implementation can guarantee
both free infrastructure and successful connections on every network.

---

## 🌐 Live Demo

**Try Daily. right now:**  
👉 [**Open Daily.**](https://daily-one-coral.vercel.app/)

---

## ⌨️ Keyboard Shortcuts & Feature Tour

### Getting Started
New browsers automatically show an **interactive guided tour** of every feature. Navigate with arrow keys or Next/Back buttons. Press **Escape** to skip anytime. Your progress is remembered automatically.

**Replay anytime:** Press **H** or use **Tools → Replay Tour**

### Global Shortcuts

| Key(s) | Action | Description |
| --- | --- | --- |
| **N** | New Card | Create a new task or note |
| **W** | New Column | Add a new status column |
| **/** | Search | Find cards by title or content |
| **E** | Scratch Pad | Quick note-taking space |
| **D** | Drawing Board | Sketch and visualize ideas |
| **A** | AI Assistants | Get intelligent suggestions |
| **O** | Image → Text | Extract text from images (OCR) |
| **F** | Diff Checker | Compare versions and track changes |
| **B** | Base64 Converter | Encode/decode data |
| **G** | Diagrams | Create flowcharts and visual diagrams |
| **J** | JSON Prettifier | Format and validate JSON |
| **1** | XML Formatter | Format, validate and minify XML |
| **2** | YAML ↔ JSON | Convert YAML to JSON and back |
| **3** | Regex Tester | Test patterns, flags, matches and replacements |
| **4** | SQL Formatter | Format SQL for multiple dialects |
| **5** | API Request Tester | Send HTTP requests and inspect responses |
| **.** | Fake Test Data Generator | Generate bulk fake names, emails, addresses and test cards; export CSV/JSON |
| **6** | Case & String Utilities | Convert case, slugify, clean, dedupe, sort and chain operations |
| **Z** | ZPL Generator | Create printer labels |
| **C** | Calendar Events | View and sync calendar |
| **M** | Time Machine | Browse history and revert changes |
| **S** | Device Sync | Preview, resolve conflicts and commit final values to original boards |
| **Q** | Collaborate | Host/join a separate live board with named cursors |
| **V** | Review Conflicts | Resolve sync conflicts |
| **R** | Refresh Ages | Update task age counters |
| **L** | Toggle Theme | Switch between light/dark mode |
| **P** | Notifications | Enable push notifications |
| **I** | Import Board | Load board JSON backup |
| **X** | Export Board | Save board JSON backup |
| **U** | Install App | Add to home screen (PWA) |
| **K** | Tools Menu | Open all features |
| **H** | Replay Tour | See guided tour again |
| **?** | Shortcuts | View this shortcut guide |
| **Escape** | Close/Clear | Exit dialogs and clear search |

### Card-Specific Controls
Inside an open card, you can:
- Manage **Priority Levels** – Set task importance
- Add **Comments** – Collaborate on card details
- Start **Timers** – Track time spent
- **Move Card** – Drag to another column
- **Delete Card** – Remove from board

💡 **Note:** Destructive operations (delete) are not assigned global shortcuts for safety.

### Advanced Features
- **Markdown Editor:** Use **Ctrl+M** / **Ctrl+Shift+M** for inline/block math
- **Diff Checker:** Use **F7** / **Shift+F7** to navigate between changes
- **Board Import:** Replaces current board — always export a backup first!

---

## 🔄 Device Sync: Agree and Commit Original Boards

### How It Works
**Device Sync** and **Collaborate** are separate header buttons, Tools entries,
dialogs and room modes. Device Sync combines your laptop/mobile boards in an
isolated preview using causal field records. Collaboration shares the host's
separate working board; it never commits over personal boards.

- **Boards, Cards, Comments & Scratch Pad** – Combined in the device-sync preview
- **Local-Only Data** – Calendar events, timers, utility inputs, and panel positions stay on each device
- **Automatic Merging** – Independent changes from different devices combine intelligently
- **Conflict Resolution** – Competing edits are flagged for manual review with full context
- **Originals Preserved** – Preview edits and conflict choices do not replace original boards
- **Explicit Final Commit** – Saves the reviewed board to each participating device's original storage
- **Confirmed Completion** – Reports success only after every participating device confirms saving
- **Offline Support** – Preview changes are cached separately and re-sent on reconnect

### Device Sync Steps

1. Open **Device Sync (S)** on the laptop and select **Create device sync room**.
2. Open **Device Sync** on the mobile and join using that room ID or device-sync invite.
3. Close the setup dialog to inspect the combined preview. Resolve every conflict
   using **Use This** or **Use Merged Text**. Choices are shared within the preview.
4. Select **Commit final board**. At least two devices must be connected and no
   conflicts may remain. Keep all participating devices online.
5. The relay checks the preview revision, asks each device to confirm the same
   records, then asks each to save. The UI shows completed/expected save counts.
   Edits are paused during this confirmation.
6. Only **Final board confirmed on N devices** means all N devices acknowledged
   saving their originals. Leaving the preview returns to the newly committed board.
   Leaving before commit restores each device's previous original instead.

Changed previews or disconnects during preparation cancel the commit. If saving
fails or a device disconnects during application, some originals may already be
saved; the UI reports an **incomplete** commit, never all-device success. Reconnect,
review and retry. A pre-commit local recovery copy is kept in
`daily_device_commit_backup`; storage failures are reported and writes are rolled
back when storage permits. There is no distributed database transaction.

**Offline devices are not counted as saved.** They must reconnect and participate
in another explicit commit. A newly joined device also needs another commit.
Device rooms and acknowledgement state are in server memory, not a durable queue.
Restarting the relay loses this state; originals and cached previews remain local.
Use one active board tab per physical device to avoid independent tabs writing the
same browser storage while a sync is in progress.

### Preview Merge Behaviors

| Scenario | Behavior |
| --- | --- |
| **New Cards (Both Devices)** | Both cards are kept; neither replaces the other |
| **Text Insertions (Different Places)** | Merged automatically without dropping text |
| **Text Deletions or Replacements** | Flagged for review — you choose which version wins |
| **Simultaneous Field Edits** | Conflict dialog shows alternatives + line/word diff |
| **Same Edit from Different Devices** | Automatically resolved (timestamp-independent) |
| **Offline & Reconnect** | Pending changes re-sent; conflicts re-opened |

Update the frontend, shared sync engine and relay together. New Device Sync rooms
require explicit-commit support; old auto-sync clients and collaboration clients
cannot join these rooms. Existing old device-room links open the new preview
workflow after updating every device. No account or paid API is required.

---

## 🚀 Getting Started Locally

### Prerequisites
- **Node.js** (v16+)
- **npm** (v8+)

### Installation & Setup

1. **Clone the repository:**
   ```powershell
   git clone https://github.com/ShubhamYadav25/Daily.git
   cd Daily
   ```

2. **Install backend dependencies:**
   ```powershell
   npm ci --prefix Backend
   ```

3. **Run tests (optional):**
   ```powershell
   npm test --prefix Backend
   ```

4. **Start the sync relay:**
   ```powershell
   npm start --prefix Backend
   ```
   The relay server runs on `http://localhost:8080`

5. **Open the app:**
   - **Option A:** Navigate to `http://localhost:8080` (automatic relay connection)
   - **Option B:** Open `index.html` and append `?syncServer=ws%3A%2F%2Flocalhost%3A8080` to use the local relay

6. **Test multi-device sync:**
   - Open **Device Sync**, create a room and join it on the other device
   - Review the combined preview and resolve conflicts
   - Select **Commit final board** and wait for every device's save confirmation

💡 **Local Network Testing:** Use your relay computer's actual IP address, not `localhost`, when testing from other physical devices.

---

## 📦 Deployment

### Hosting & Deployment Options

#### Option 1: Vercel (Recommended for Quick Start)
- Frontend automatically deployed to Vercel
- Zero configuration needed
- Use default relay: `wss://daily-2.onrender.com`
- The default relay runs on Render's free plan, which sleeps after 15 minutes without inbound traffic and takes about a minute to wake. File Sharing retries the first connection for up to two minutes and sends a keepalive every 60 seconds so active rooms stay awake. The first connection after idle can still be slower.

#### Option 2: Self-Hosted (Full Control)
Deploy all components together:

1. **Backend:** Deploy [Backend/server.js](Backend/server.js)
2. **Sync Engine:** Include [sync-engine.js](sync-engine.js)
3. **Frontend:** Deploy the React frontend
4. **Reload Clients:** Update all connected clients after deployment

### Architecture & Limitations

**Relay Behavior:**
- **No Content Authority** – Relay merges records, broadcasts decisions, doesn't control content
- **In-Memory Storage** – Device-sync and collaboration rooms stay in memory until relay restart
- **No Persistent Database** – Recovery depends on at least one client's retained local history
- **Always Export Backups** – Before clearing browser storage, export your board as JSON

**Data Security:**
- **No Account Authentication** – Room IDs are access tokens
- **No End-to-End Encryption** – Use HTTPS/WSS for deployed sync
- **Share Wisely** – Only share room IDs with trusted collaborators
- **Storage Full Alerts** – App notifies you if local storage is exhausted

### Testing

Run frontend shortcut tests from the repository root:

```powershell
node --test frontend.test.js
```

---

## 👥 Live Collaborative Boards (Teams & Groups)

### Getting Started with Collaboration

1. **Open Daily.** and select **Collaborate** (desktop or mobile)
2. **Enter your name** and sync server URL (optional)
3. **Host a shared board** or **join an existing room**
4. **Share the invite link** with teammates

This is **not Device Sync**. The host's current board is copied into a separate
collaborative workspace. Joiners see that shared board rather than importing their
own cards, and can edit it like the host. Live named cursors remain visible to the
host and other participants. **Leave board & restore personal board** restores
each person's untouched original. There is deliberately no final-commit control
in collaboration; use **Device Sync** when you want to agree and update originals.
Only one of these room sessions is active in a tab at a time; switching features
leaves the previous workspace without silently committing its preview.

### How Live Collaboration Works

**What's Shared:**
- ✅ Columns and cards
- ✅ Card content (title, notes, priority, color)
- ✅ Comments and metadata
- ✅ Scratch Pad

**What Stays Local:**
- 🔒 Calendar events
- 🔒 Timers
- 🔒 Utility inputs
- 🔒 Panel positions

### Live Features

| Feature | Description |
| --- | --- |
| **Live Cursors** | See everyone's mouse pointer with their name labeled |
| **Real-Time Editing** | Changes appear instantly while collaborators type |
| **Presence Indicators** | Shows who's online and viewing which cards |
| **Follow Host** | Automatically view the card the host is working on |
| **Instant Sync** | 80ms batching + network latency; truly competitive edits get conflict review |
| **No Subscriptions** | Completely free on self-hosted servers |
| **Conflict Resolution** | Shared conflict dialog for competing edits |

### Completely Free Local/LAN Setup

**Single Network:**
```powershell
npm start --prefix Backend
# On other devices: http://YOUR-LAN-IP:8080
```

**Remote Internet Collaboration:**
- Deploy relay on a reachable machine
- Enter `wss://your-domain.com` as sync server
- HTTPS pages require WSS connections

💡 **Room Persistence:** Rooms stay in relay memory until backend restart. Export important boards regularly.

---

## 🔐 Data Privacy & Security

✅ **Privacy by Default**  
- No account required
- No signup or login
- Data stays on your device (LocalStorage)
- Optional sync only when you enable it

✅ **Export & Backup**  
- Export your entire board as JSON anytime
- Backup before clearing browser storage
- Restore from JSON backup anytime

⚠️ **Security Notes**  
- Use HTTPS/WSS for sync over the internet
- Room IDs grant full access — share only with trusted people
- No end-to-end encryption — suitable for internal teams, not high-security use cases
- Always keep local backups of important boards

---

## 📸 Screenshots

![Daily. Board View](image.png)

---

## 🤝 Contributing

Have ideas for improvements? Found a bug? We'd love your feedback!

- **Report Issues** – Open an issue on GitHub
- **Suggest Features** – Share your ideas in discussions
- **Fork & Contribute** – Submit pull requests for bug fixes and features

---

## 📄 License

[View License](LICENSE)

---

## ❤️ Support

If Daily. helps you stay organized, consider:

- **⭐ Star this repository** – Spread the word!
- **📣 Share with friends** – Help others discover Daily.
- **💬 Give feedback** – Your ideas make Daily. better
- **🐛 Report bugs** – Help us improve reliability

---

## 🚀 What's Next?

**Planned Features & Improvements:**
- 📱 Native mobile apps (iOS, Android)
- 🔗 Integrations (Slack, Teams, Zapier)
- 📊 Advanced analytics & insights
- 🎨 Custom themes & branding
- 📲 Offline-first enhancements
- 🤖 AI-powered features

**Have a feature request?** Let us know! Your feedback shapes Daily.'s future.

---

**Built with ❤️ for makers, students, teams, and everyone in between.**

Start using Daily. today and reclaim your productivity. 🚀