<p align="center">
  <a href="https://waqar-743.github.io/SnapNote/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/images/icon-dark.png">
      <img src="docs/images/icon-light.png" alt="SnapNote — Private Clipboard Manager and Notes Workspace for Windows" width="88">
    </picture>
  </a>
</p>

<h1 align="center">SnapNote</h1>

<p align="center">
  <strong>A private, local-first clipboard manager and notes workspace for Windows 10 &amp; 11.</strong><br>
  Everything you copy — text, links, images, snippets, and rich notes — searchable in a second with <code>Alt + X</code>, strictly on your own PC.
</p>

<p align="center">
  <a href="https://waqar-743.github.io/SnapNote/"><img src="https://img.shields.io/badge/Website-waqar--743.github.io%2FSnapNote-b24724?style=for-the-badge" alt="Visit SnapNote Website"></a>
  <a href="https://github.com/Waqar-743/SnapNote/releases/latest"><img src="https://img.shields.io/github/v/release/Waqar-743/SnapNote?style=for-the-badge&color=d99000&label=Latest%20Release" alt="Latest Release"></a>
  <a href="https://github.com/Waqar-743/SnapNote/actions"><img src="https://img.shields.io/badge/Windows-10%20%26%2011%20x64-1f8a65?style=for-the-badge" alt="Windows 10 & 11 x64"></a>
  <a href="https://waqar-743.github.io/SnapNote/#privacy"><img src="https://img.shields.io/badge/Privacy-100%25%20Local%20%C2%B7%20AES--256-16130f?style=for-the-badge" alt="100% Local & AES-256"></a>
</p>

<p align="center">
  <a href="https://waqar-743.github.io/SnapNote/#download">Download for Windows</a> ·
  <a href="https://waqar-743.github.io/SnapNote/#features">Features</a> ·
  <a href="https://waqar-743.github.io/SnapNote/#quick-access">Alt+X Quick Access</a> ·
  <a href="https://waqar-743.github.io/SnapNote/#privacy">Privacy</a> ·
  <a href="https://waqar-743.github.io/SnapNote/#faq">FAQ</a>
</p>

<br>

<p align="center">
  <a href="https://waqar-743.github.io/SnapNote/#top">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/images/workspace-dark.png">
      <img src="docs/images/workspace-light.png" alt="SnapNote workspace showing searchable clipboard cards, folders, snippets, and rich notes" width="880">
    </picture>
  </a>
</p>

---

## Why SnapNote?

You copy a useful command, a paragraph from an article, a screenshot, or a message you'll need again in ten minutes — and the standard clipboard quietly overwrites it.

**SnapNote** keeps everything you copy in one fast, calm Windows workspace without ever sending a byte to the cloud. No account, no login, no telemetry — just your clipboard history, reusable snippets, image tools, and rich notes living securely on your own device.

## Key Features

- **Paper Studio Desktop Interface** — A calm frameless window with its own title bar, sidebar of views, folders and sessions, a 1-click **Keep on top** pin, theme-matched dialogs, warm light & dark "night desk" themes, and a layout that adapts down to the compact quick-access window.
- **Floating `Alt + X` Quick Access** — Press `Alt + X` from any Windows app to pop up a compact searchable clipboard window. Press it again to hide it back to the system tray.
- **Searchable Clipboard History** — Automatically captures, deduplicates, and indexes text, links, and images locally. Every text, link, snippet, and image card includes 1-click **Copy** confirmation and direct **Delete**, plus multi-select bulk copy and bulk delete.
- **Folders, Sessions & Favorites** — Park long-term projects in folders, group research into sessions, and star favorites so clearing history always preserves what matters.
- **Reusable Snippet Templates** — Turn recurring replies or commands into templates with `{{variables}}`; SnapNote prompts for each variable in a clean modal while keeping the original template untouched.
- **Rich-Text Notes Editor** — Built on [TipTap](https://tiptap.dev/) with headings, lists, task checklists, blockquotes, code blocks, undo/redo, and direct image paste with inline OCR and undoable image removal.
- **Paste Into the App You're Using** — Send any clip straight into the app you were working in, paste the clipboard as plain text with `Ctrl + Alt + V`, and drive Quick Access entirely from the keyboard (`↑ ↓`, `Enter`, `Ctrl + 1…9`).
- **Snippet Expansion Everywhere** — Give a snippet an abbreviation like `sig`, type it in any app and press `Ctrl + Alt + E` to expand it. `date`, `time` and `clipboard` work out of the box.
- **Notes You Can Take Anywhere** — Export a note as Markdown or print it to PDF, add any clip to the open note, and read code with syntax highlighting in notes and clips.
- **Built-In Image Tools & Offline OCR** — Crop and annotate screenshots, pin reference images above other windows, and extract searchable text locally with the bundled [Tesseract OCR](https://github.com/tesseract-ocr/tesseract) engine. English is built in; download any of 20 more languages (Urdu, Arabic, Hindi, Chinese, Japanese, Korean, Russian, French, German, Spanish and others) from Settings when you need them.
- **Optional AES-256 Vault & Encrypted Backups** — Lock the local workspace at rest with AES-256-GCM + PBKDF2-SHA256, lock automatically when idle or with Windows, auto-delete old clips, and export or merge-import plain or password-encrypted JSON backups anytime.
- **Encrypted Sync Without a Cloud** — Optionally sync clips and notes between your own PCs on the same local network, end-to-end encrypted with a passphrase only you know.

## Download for Windows

Prebuilt, self-contained **Windows 10 & 11 (x64)** installers are compiled and validated automatically by the [Windows build pipeline](https://github.com/Waqar-743/SnapNote/actions) and also available from the [SnapNote Download Hub](https://waqar-743.github.io/SnapNote/#download):

| Installer | Type | Notes |
| --- | --- | --- |
| [`SnapNote_2.1.0_x64_en-US.msi`](https://github.com/Waqar-743/SnapNote/releases/latest) | MSI installer | **Recommended** — clean standard Windows install |
| [`SnapNote_2.1.0_x64-setup.exe`](https://github.com/Waqar-743/SnapNote/releases/latest) | NSIS executable | Standalone setup wizard |
| [`SnapNote_2.1.0_SHA256SUMS.txt`](https://github.com/Waqar-743/SnapNote/releases/latest) | SHA-256 checksums | Verify downloads via PowerShell `Get-FileHash` |

> **Zero extra runtimes:** The C runtime is statically linked, so SnapNote runs on a fresh Windows 10/11 machine without installing Visual C++ Redistributable. Because indie builds are unsigned, Windows SmartScreen may ask for confirmation on first install — see the [v2.1.0 release notes](docs/releases/v2.1.0.md) and check the [latest release](https://github.com/Waqar-743/SnapNote/releases/latest) checksums anytime.

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Alt + X` | Show / hide floating Quick Access window |
| `Ctrl + Alt + C` | Capture current clipboard into the active rich note |
| `Ctrl + Alt + O` | Bring SnapNote to the foreground |
| `Ctrl + Alt + V` | Paste the clipboard as plain text into the current app |
| `Ctrl + Alt + E` | Expand the snippet abbreviation before the cursor in any app |
| `↑ ↓` · `Enter` · `Shift + Enter` | In Quick Access: move, paste into your app, copy |
| `Ctrl + 1` … `9` | In Quick Access: paste clip by number |
| `Ctrl + K` | Focus instant clip search |
| `Ctrl + B` / `I` / `U` | Bold / italic / underline in notes |
| `Ctrl + Shift + X` / `H` | Strikethrough / highlight in notes |
| `Ctrl + Z` / `Ctrl + Shift + Z` | Undo / redo in notes |
| `Escape` | Clear search or close active dialog, drawer, or detail pane |

*(On macOS development builds, use `Command` in place of `Ctrl`. Reserved global shortcuts are surfaced gracefully without blocking startup.)*

## Privacy & Local Storage

SnapNote is **local-first by design** — see the full pledge on the [SnapNote Privacy page](https://waqar-743.github.io/SnapNote/#privacy):

- **Zero accounts, zero servers, zero telemetry.** SnapNote works completely offline and never uploads clips, notes, or screenshots. It only goes online when you choose to download an OCR language. Optional device-to-device sync stays on your local network and is encrypted with your own passphrase.
- **Transactional local storage.** Workspace data lives inside IndexedDB within the app's device profile (`come.codespace.snapnote`), preserving legacy note migration and recovery safety.
- **Optional AES-256-GCM encryption.** Enabling vault encryption rewrites stored data with AES-256-GCM and PBKDF2-SHA256, then removes legacy plaintext copies after confirmation. Locking immediately pauses capture and closes pinned image windows.
- **Local-only OCR.** Screenshot text extraction runs entirely on your PC with the Tesseract engine bundled in the installer. Extra languages are fetched from the Tesseract project only when you ask, and their size and SHA-256 are checked before use.

## Build From Source

Built with [Tauri v2](https://v2.tauri.app/), Rust, React 19, TypeScript, and Vite.

Prerequisites: Node 20.19+ (or Node 22/24), stable Rust, and the [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/). On Windows, installer builds require Visual Studio C++ Build Tools and WebView2; development OCR uses Tesseract on your `PATH` (release installers bundle it via `scripts/bundle-tesseract.ps1`).

Run commands inside `snapnote/`:

```bash
npm ci
npm run tauri dev
```

Commits are credited to the repository owner only. Turn on the hook that refuses AI co-author lines (CI checks every push too):

```bash
git config core.hooksPath .githooks
```

Validation & production build commands:

```bash
npm test
npm run format:check
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --locked
npm run tauri build
```

## Links & Documentation

- **Official Website:** [waqar-743.github.io/SnapNote](https://waqar-743.github.io/SnapNote/) ([website source & preview](website/README.md))
- **Releases & Installers:** [GitHub Releases](https://github.com/Waqar-743/SnapNote/releases)
- **Desktop User Guide:** [docs/DESKTOP-GUIDE.md](docs/DESKTOP-GUIDE.md)
- **Architecture:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **Release Notes:** [docs/releases](docs/releases)
- **Author:** [Waqar Ahmed (@Waqar-743)](https://github.com/Waqar-743)
