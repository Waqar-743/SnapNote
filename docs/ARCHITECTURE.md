# SnapNote architecture

SnapNote is a Tauri v2 desktop app: a Rust shell for everything native and a React 19 + TypeScript interface rendered in the system WebView. There is no server; all data stays in the app's WebView profile (identifier `come.codespace.snapnote`, unchanged so older installs keep their data).

```mermaid
flowchart LR
  subgraph Rust["src-tauri/src/main.rs"]
    Poll[Clipboard poller] --> Events
    Keys[Global shortcuts<br/>Alt+X · Ctrl+Alt+C/O/V/E] --> Events
    Tray[Tray menu] --> Events
    Cmds[Commands: copy, paste, OCR, pin, export, sync, quit]
  end
  Cmds --- Native[native.rs<br/>focus, keystrokes, idle, lock]
  Cmds --- OCR[ocr.rs<br/>bundled Tesseract]
  Cmds --- Sync[sync.rs<br/>LAN TCP :47321]
  Events((events)) --> App
  App[App.tsx<br/>state, effects, actions] --> Cmds
  App --> Library[Library.tsx<br/>clip grid, detail pane]
  App --> Notes[NotesWorkspace.tsx<br/>TipTap editor]
  App --> Settings[SettingsPanel.tsx]
  App --> Model[workspace.ts<br/>types, validation, search, pruning]
  App --> Store[storage.ts<br/>IndexedDB + AES-GCM vault]
  Store --> Backup[backup.ts<br/>encrypted export / merge import]
```

## Frontend (`snapnote/src`)

| File | Responsibility |
| --- | --- |
| `App.tsx` | Starter walkthrough, lock screen, layout (title bar, sidebar, main, status bar), quick-access mode, native event listeners, shortcuts, all clip actions. |
| `workspace.ts` | Pure data layer: types, validation of saved/imported data, `addClip` with de-duplication and protected pruning, search, view filters, template variables, backup merge. Unit-tested in `tests/`. |
| `storage.ts` | Transactional IndexedDB persistence, legacy localStorage migration, optional AES-256-GCM encryption with PBKDF2-SHA256, serialized writes. |
| `backup.ts` | Plain or password-encrypted JSON backups; the same sealed format is used for sync payloads. |
| `sync.ts` | LAN sync hook: answers `sync-request` events, runs **Sync now** and automatic sync, merges with `syncMerge`. |
| `ocr.ts` | OCR language selection and display names, calls the native recognizer. |
| `markdown.ts` | Converts note HTML to Markdown for export. Unit-tested. |
| `highlight.ts`, `components/Code.tsx` | lowlight setup and lazy syntax-highlighted code clips. |
| `components/Library.tsx` | Search toolbar, grid/list clip cards, multi-select bar, detail pane (edit, tags, folder/session, snippet, OCR, image actions). |
| `components/NotesWorkspace.tsx` | Notes list and the TipTap editor (formatting, tasks, code, images with inline OCR, capture insertion). Lazy-loaded. |
| `components/SettingsPanel.tsx` | Settings, help and shortcuts, encryption, lock, backups, clear history. |
| `components/ImageTools.tsx` | Crop and annotate (lazy-loaded). |
| `components/AppDialog.tsx`, `WindowChrome.tsx`, `ui.tsx` | Themed prompt/confirm dialogs, frameless window controls and resize edges, shared icon button and brand mark. |
| `styles.css` | The whole "Paper Studio" design system: light and dark tokens, layout, components, responsive rules. |

## Native shell (`snapnote/src-tauri/src/main.rs`)

A background thread polls the clipboard (text and images, size-capped) and emits `clipboard-history` only while capture is enabled. Global shortcuts toggle quick access, capture into the open note, or bring the window forward; conflicts are reported, not fatal. Commands write the clipboard, run Tesseract OCR off the UI thread, open always-on-top pinned image windows, write backups to Downloads, and quit after the frontend has saved. Closing the window hides it to the tray.

- `native.rs` — per-OS helpers: remember and re-activate the previously focused window, synthesize Paste/Copy/select-word keystrokes (Windows `SendInput`, Linux `xdotool`, macOS `osascript`), idle time (`GetLastInputInfo`) and Windows session lock detection. Used by **Paste into app**, `Ctrl+Alt+V`, `Ctrl+Alt+E` snippet expansion and auto-lock.
- `ocr.rs` — runs Tesseract from the bundled `tesseract/` resource folder (falling back to `PATH`) with the chosen `-l` languages. Models live in the app's local data folder (`tessdata/`, seeded with the built-in English). A fixed catalog pins each downloadable tessdata_fast 4.1.0 model to its exact size and SHA-256: the webview downloads the file (CSP allows only `raw.githubusercontent.com`) and sends the bytes as a raw IPC body to `ocr_install_language`, which verifies them before writing. `scripts/build-tesseract.ps1` compiles a lean, statically linked `tesseract.exe` with vcpkg (no curl or libarchive, so no DLLs), and `scripts/bundle-tesseract.ps1` packs it with the English model for the Windows installers after checking it reads a real image. `scripts/dll-closure.py` lists the DLLs a fallback engine needs.
- `sync.rs` — a small framed TCP protocol on port 47321. The listening device forwards each sealed request to the frontend and returns its sealed reply; the payload is always the AES-256-GCM encrypted workspace, so the shell never sees plaintext.

## Data rules

- Capture is opt-in and starts paused. Locking pauses capture and closes pinned images.
- Favorites, snippets and clips in a folder or session are never pruned by the history limit or by **Clear recent history**.
- Imports are validated and merged; conflicting notes are kept side by side, and invalid or over-capacity files change nothing.
- Auto-expiry (**Delete old clips**) follows the same protection rules as pruning.
- Sync merges by item id with last-edit-wins (`editedAt`/`updatedAt`) and deletion tombstones (`removed`), and de-duplicates clips with identical content.

## Testing

- `npm test` — data-layer unit tests; `cargo test` — Rust helpers.
- `scripts/native-smoke.py` drives the real desktop app through tauri-driver (38 end-to-end checks on Linux/WebKitGTK and Windows/WebView2): clipboard round-trips, OCR, image tools, pinning, shortcuts, notes, encryption, relaunch, backups, keyboard quick access, paste into the previous app, snippet expansion, Markdown export, OCR language listing, download and removal, and LAN sync. Set `SNAPNOTE_PRODUCT_SHOTS=1` to also capture the website screenshots.
