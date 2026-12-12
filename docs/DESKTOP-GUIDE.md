# Using SnapNote

## Start with a clip

Launch the desktop app. Capture starts paused on a new workspace. SnapNote opens as a small **quick-access** window with an icon rail for every view, so a compact window is enough for everyday borrowing and copying. In any narrow window, **Folders and sessions** opens them in a drawer. Use **Open workspace** whenever you want the full room; the window grows with you. Copy text or an image in another app, return to SnapNote, and select **Capture now**. Enable automatic capture if you want SnapNote to keep supported clipboard changes while it is running. Pause before copying private material.

Select a clip to inspect or edit it, then use **Copy clip** and paste normally, or **Paste into app** to send it straight into the app you were using before SnapNote. **Ctrl+Alt+V** pastes whatever is on the clipboard as plain text, without fonts, colors or links. SnapNote preserves text indentation and line breaks. Copying the same content again reuses its clip rather than creating another entry.

## Find and organize

Use **Ctrl+K** to search titles, text, tags and text extracted from images. Add a favorite for quick retrieval, create folders for projects, or select multiple clips and choose **Group in session**. Folder/session names can be changed; removing a collection keeps its clips.

Select multiple text clips and choose **Copy text together** to copy them separated by blank lines. Images can belong to a session too, but combined copying currently supports text only.

Mark text as a reusable snippet in its details. Use placeholders such as `Hello {{name}}` to create a template. **Copy template** asks for each value and keeps the saved template unchanged.

Give a clip or snippet an **abbreviation** in its details, such as `sig`. In any app, type the abbreviation and press **Ctrl+Alt+E**: SnapNote replaces it with the full text and then restores your clipboard. `date`, `time` and `clipboard` are built in. SnapNote must be running (it can stay in the tray).

## Work with images

Select an image for **Extract text**, **Edit image**, or **Pin to screen**. Extracted text becomes searchable and can be copied separately. Draw annotations or select and apply a crop; saving creates another clip and keeps the source image. Editing resizes images larger than 4096 pixels. Pinning opens an image window above other apps.

Use the trash button beside an image clip's copy button to delete it, then confirm. In Notes, **Delete image** under a pasted image removes that image from the note; **Undo** restores it. Clips and embedded note images are independent copies.

OCR works locally with the Tesseract engine bundled in the installer. English is built in. **Settings → Text recognition → Download more languages** adds any of 20 others (Arabic, Bengali, Chinese Simplified and Traditional, Dutch, French, German, Hindi, Indonesian, Italian, Japanese, Korean, Persian, Portuguese, Punjabi, Russian, Spanish, Turkish, Urdu, Vietnamese), between 0.4 and 6 MB each. SnapNote fetches the file once from the Tesseract project on GitHub, checks its size and SHA-256 and selects it; the **×** beside a downloaded language removes it again. Select several languages for mixed-language images. Development builds use a Tesseract installation on `PATH` and also offer its installed languages.

## Keep writing in notes

Your existing rich-text notes remain in **Notes**. Create, rename, switch and close notes from the notes list beside the editor. Formatting, lists, tasks, code, undo/redo, image paste and inline OCR are retained. Code blocks are syntax highlighted. Use **Export as Markdown** to save the note to Downloads, or **Print or save as PDF** to print it or choose *Save as PDF* in the print dialog. **Add to note** in any clip's details drops that clip into the open note. Note search is separate from clip search. Closing a nonempty note asks before deleting it; keep a backup if you need it later.

## Reach the workspace quickly

- **Alt+X:** show or hide floating quick access. Press it again while the quick window is focused to hide it. **Open workspace** restores the full window.
- **Ctrl+Alt+C:** deliberately capture the current clipboard into the active rich note.
- **Ctrl+Alt+O:** show and focus SnapNote.
- **Ctrl+Alt+V:** paste the clipboard as plain text into the current app.
- **Ctrl+Alt+E:** expand the abbreviation just before the cursor in any app.
- **Escape:** close the current dialog, detail pane or quick panel; in quick access it hides the window.

Quick access works without a mouse: type to search, **↑ ↓** (and **← →**, **Home**, **End** outside the search box) move the highlight, **Enter** pastes the highlighted clip into the app you were using, **Shift+Enter** copies it, **Ctrl+1…9** pastes a clip by its number and **Delete** removes it. In the full workspace, **Enter** opens the highlighted clip and **Ctrl+Enter** pastes it.

Use Command in place of Ctrl on macOS. Shortcut conflicts appear in the app and do not prevent startup. Closing the main window saves your work and keeps SnapNote in the system tray, so **Alt+X brings the quick window back at any time** — even if you have not looked at SnapNote in a while. Choose **Quit SnapNote** in the tray menu to exit completely; shortcuts and capture rest until you start the app again.

## Privacy, passwords and backups

**About SnapNote** in Settings shows the installed version and developer, Waqar Ahmed.

**Settings & privacy** controls capture, retention and floating behavior. **Delete old clips** removes clips older than 1, 7, 30 or 90 days; like history pruning, it never touches the protected content listed below. Ordinary history pruning and **Clear recent history** preserve notes, favorites, snippets and clips assigned to a folder or session.

Optional workspace encryption protects the stored notes and clips with a password. It removes preserved plaintext legacy note copies after your confirmation and a successful encrypted save. Keep the password: there is no password recovery. **Lock workspace now** pauses capture, closes pinned image windows and hides the workspace until you unlock it. With encryption on you can also **Lock when idle** after a chosen number of minutes without keyboard or mouse input, and **Lock with Windows** whenever you lock your PC. Unlocked content and the operating system clipboard remain accessible in memory; locking does not erase the system clipboard.

**Export backup** saves a new file to Downloads. Enter a separate backup password for an encrypted export, or leave it blank for readable JSON. Test a restore and keep copies outside this device. To restore, provide the backup password if needed, then select **Import backup**. Imports merge content, preserve conflicting notes as separate notes and reject invalid or over-capacity results before changing your data.

## Sync between your own devices

SnapNote can sync clips, notes, folders and sessions between two of your PCs on the same local network, with no cloud in between. In **Settings → Sync between your devices**, enter the same **sync passphrase** on both PCs. On one, turn on **Allow sync with this device** and note the address it shows. On the other, enter that address and select **Sync now**, or turn on **Sync automatically** (every five minutes). Everything sent is encrypted with AES-256-GCM using your passphrase; a device with the wrong passphrase gets nothing. Edits and deletions merge both ways, newest change wins. Windows may ask you to allow SnapNote through the firewall the first time (port 47321).

The offline core makes no account, cloud or telemetry requests. The only download is an OCR language you choose in Settings. The app currently has no per-app exclusions; the tray keeps it reachable without a visible window.
