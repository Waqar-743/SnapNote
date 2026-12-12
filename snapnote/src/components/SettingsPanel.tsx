import { useEffect, useRef, useState, type ReactNode } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  Download,
  ExternalLink,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { SyncStatus } from "../sync";
import { version } from "../../package.json";
import { createBackup, readBackup } from "../backup";
import { download, enableWorkspaceEncryption, encryptedWorkspace } from "../storage";
import {
  AUTO_LOCK_MINUTES,
  expireClips,
  EXPIRY_DAYS,
  forget,
  mergeWorkspace,
  protectedClip,
  pruneClips,
  type Settings,
  type Workspace,
} from "../workspace";
import type { ConfirmOptions } from "./AppDialog";
import { errorText, IconButton } from "./ui";
import {
  downloadLanguage,
  languageName,
  megabytes,
  ocrCatalog,
  removeLanguage,
  type OcrLanguage,
} from "../ocr";

const native = isTauri();
const PROJECT_URL = "https://github.com/Waqar-743/SnapNote";
export const SHORTCUTS = [
  ["Alt + X", "Show / hide quick access"],
  ["Ctrl + Alt + C", "Capture into the active note"],
  ["Ctrl + Alt + O", "Show SnapNote"],
  ["Ctrl + Alt + V", "Paste clipboard as plain text"],
  ["Ctrl + Alt + E", "Expand the snippet abbreviation before the cursor"],
  ["Ctrl + K", "Search clips or notes"],
  ["Ctrl + B / I / U", "Format note text"],
  ["Ctrl + Shift + X", "Strikethrough"],
  ["Ctrl + Shift + H", "Highlight"],
  ["Ctrl + Z", "Undo in notes"],
  ["Ctrl + Shift + Z", "Redo in notes"],
  ["Escape", "Close current panel"],
];

type Props = {
  mode: "settings" | "help";
  onClose: () => void;
  messages: ReactNode;
  latest: { current: Workspace | null };
  setWorkspace: (w: Workspace) => void;
  mutate: (fn: (w: Workspace) => Workspace) => void;
  run: (action: () => Promise<void>) => Promise<void>;
  notify: (message: string) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  floating: boolean;
  setFloating: (enabled: boolean) => void;
  onLock: () => void;
  onCleared: () => void;
  sync: { status: SyncStatus; syncNow: () => Promise<void> };
};

export default function SettingsPanel(props: Props) {
  const { mode, latest, mutate, run, notify, confirm } = props;
  const settings = latest.current!.settings;
  const [busy, setBusy] = useState(false);
  const [vault, setVault] = useState({ password: "", confirmation: "" });
  const [backupPassword, setBackupPassword] = useState("");
  const [passphrase, setPassphrase] = useState(settings.syncSecret);
  const { status: syncStatus, syncNow } = props.sync;
  const savePassphrase = (value: string) => {
    setPassphrase(value);
    if (!value || (value.length >= 10 && value.length <= 200)) setSetting("syncSecret", value);
  };
  const importRef = useRef<HTMLInputElement>(null);
  const [catalog, setCatalog] = useState<OcrLanguage[] | string>([]);
  const [downloads, setDownloads] = useState<Record<string, number>>({});
  const loadCatalog = () =>
    ocrCatalog()
      .then(setCatalog)
      .catch((e) => setCatalog(errorText(e)));
  useEffect(() => {
    if (native && mode === "settings") void loadCatalog();
  }, [mode]);
  const installed = typeof catalog === "string" ? [] : catalog.filter((l) => l.installed);
  const available =
    typeof catalog === "string"
      ? []
      : catalog
          .filter((l) => !l.installed)
          .sort((a, b) => languageName(a.code).localeCompare(languageName(b.code)));
  const toggleLanguage = (code: string, on: boolean) => {
    const next = on
      ? [...settings.ocrLanguages, code]
      : settings.ocrLanguages.filter((l) => l !== code);
    if (next.length && next.length <= 10) setSetting("ocrLanguages", next);
  };
  const fetchLanguage = (language: OcrLanguage) =>
    run(async () => {
      const progress = (fraction: number) =>
        setDownloads((d) => ({ ...d, [language.code]: fraction }));
      progress(0);
      try {
        await downloadLanguage(language, progress);
      } finally {
        setDownloads(({ [language.code]: _, ...rest }) => rest);
      }
      await loadCatalog();
      if (settings.ocrLanguages.length < 10)
        setSetting("ocrLanguages", [...settings.ocrLanguages, language.code]);
      notify(`${languageName(language.code)} is ready for text recognition.`);
    });
  const dropLanguage = (language: OcrLanguage) =>
    run(async () => {
      await removeLanguage(language.code);
      const next = settings.ocrLanguages.filter((l) => l !== language.code);
      setSetting("ocrLanguages", next.length ? next : ["eng"]);
      await loadCatalog();
    });
  const busyRun = (action: () => Promise<void>) =>
    run(async () => {
      setBusy(true);
      try {
        await action();
      } finally {
        setBusy(false);
      }
    });
  const setSetting = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    mutate((w) => ({ ...w, settings: { ...w.settings, [key]: value } }));

  const changeLimit = async (limit: number) => {
    const w = latest.current!;
    const removed = w.clips.length - pruneClips(w.clips, limit).length;
    if (
      removed &&
      !(await confirm({
        title: `Remove ${removed} older ${removed === 1 ? "clip" : "clips"}?`,
        description: `Keeping ${limit} clips removes the oldest unorganized ones now. Favorites, snippets, and grouped clips are kept.`,
        confirmLabel: "Apply limit",
        tone: "danger",
        icon: "warning",
      }))
    )
      return;
    mutate((w) => ({
      ...w,
      settings: { ...w.settings, historyLimit: limit },
      clips: pruneClips(w.clips, limit),
    }));
  };
  const changeExpiry = async (days: number) => {
    const w = latest.current!;
    const removed = w.clips.length - expireClips(w.clips, days).length;
    if (
      removed &&
      !(await confirm({
        title: `Delete ${removed} old ${removed === 1 ? "clip" : "clips"} now?`,
        description: `Clips unused for ${days} ${days === 1 ? "day" : "days"} are removed now and from then on. Favorites, snippets, and grouped clips are kept.`,
        confirmLabel: "Turn on cleanup",
        tone: "danger",
        icon: "warning",
      }))
    )
      return;
    mutate((w) => ({
      ...w,
      settings: { ...w.settings, expireDays: days },
      clips: expireClips(w.clips, days),
    }));
  };
  const encrypt = () =>
    run(async () => {
      if (vault.password !== vault.confirmation)
        throw new Error("The workspace passwords do not match.");
      const ok = await confirm({
        title: "Encrypt local workspace?",
        description:
          "This encrypts your workspace and removes old plaintext copies after saving. Keep your password and a backup safe—there is no password recovery.",
        confirmLabel: "Encrypt workspace",
        icon: "warning",
      });
      if (!ok) return;
      await busyRun(async () => {
        await enableWorkspaceEncryption(latest.current!, vault.password);
        setVault({ password: "", confirmation: "" });
        notify("Your local workspace is now password encrypted.");
      });
    });
  const exportBackup = () =>
    busyRun(async () => {
      const data = await createBackup(latest.current!, backupPassword);
      if (native) {
        notify(`Backup saved: ${await invoke<string>("export_backup", { data })}`);
      } else {
        download(`SnapNote-backup-${new Date().toISOString().slice(0, 10)}.json`, data);
        notify("Backup downloaded.");
      }
    });
  const importBackup = (file: File) =>
    busyRun(async () => {
      if (file.size > 200_000_000) throw new Error("Choose a backup smaller than 200 MB.");
      const incoming = await readBackup(await file.text(), backupPassword);
      // Merge and validate before any state update, so a failure changes nothing.
      props.setWorkspace(mergeWorkspace(latest.current!, incoming));
      notify("Backup merged. Existing notes were preserved.");
    });
  const clearHistory = async () => {
    const ok = await confirm({
      title: "Clear recent history?",
      description:
        "Unorganized clips will be removed. Favorites, snippets, grouped clips, and notes will be kept.",
      confirmLabel: "Clear history",
      tone: "danger",
      icon: "delete",
    });
    if (!ok) return;
    mutate((w) => ({
      ...w,
      clips: w.clips.filter(protectedClip),
      removed: forget(
        w.removed,
        w.clips.filter((c) => !protectedClip(c)).map((c) => c.id),
      ),
    }));
    props.onCleared();
    notify("Recent history cleared.");
  };
  const password = (key: keyof typeof vault, label: string, placeholder: string) => (
    <label className="field-label">
      {label}
      <input
        type="password"
        autoComplete="new-password"
        value={vault[key]}
        placeholder={placeholder}
        onChange={(e) => setVault({ ...vault, [key]: e.target.value })}
      />
    </label>
  );

  return (
    <div className="modal-backdrop" onClick={props.onClose}>
      <section
        className={`modal ${mode}`}
        role="dialog"
        aria-modal="true"
        aria-label={mode === "settings" ? "Settings and privacy" : "Keyboard shortcuts"}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-heading">
          <div>
            <h2>{mode === "settings" ? "Settings & privacy" : "Keyboard shortcuts"}</h2>
            <p>
              {mode === "settings"
                ? "Local by default. You decide what stays."
                : "Keep your hands where your ideas happen."}
            </p>
          </div>
          <IconButton autoFocus label="Close dialog" icon={X} size={18} onClick={props.onClose} />
        </header>
        {props.messages}
        {mode === "help" ? (
          <div className="shortcut-list">
            {SHORTCUTS.map(([key, label]) => (
              <div key={key}>
                <span>{label}</span>
                <kbd>{key}</kbd>
              </div>
            ))}
            <p className="muted">
              On macOS, use Command in place of Ctrl. Global shortcuts can be reserved by another
              app; conflicts appear in the workspace.
            </p>
          </div>
        ) : (
          <div className="settings-grid">
            <div className="settings-column">
              <section className="settings-card" aria-label="About SnapNote">
                <h3>About SnapNote</h3>
                <p>
                  Version <strong>{version}</strong> · Developer <strong>Waqar Ahmed</strong>
                </p>
                <button
                  type="button"
                  className="text-button"
                  onClick={() =>
                    void run(async () => {
                      if (native)
                        await invoke("plugin:opener|open_url", {
                          url: PROJECT_URL,
                        });
                      else window.open(PROJECT_URL, "_blank", "noopener");
                    })
                  }
                >
                  <ExternalLink size={13} /> Source, docs, and releases on GitHub
                </button>
              </section>
              <section className="settings-card">
                <h3>Clipboard & privacy</h3>
                <label className="setting-row">
                  <span>
                    <strong>Automatic clipboard history</strong>
                    <small>
                      Capture text and images while SnapNote runs. Pause before copying secrets.
                    </small>
                  </span>
                  <input
                    type="checkbox"
                    className="switch"
                    disabled={!native}
                    checked={settings.capture}
                    onChange={(e) => setSetting("capture", e.target.checked)}
                  />
                </label>
                <label className="setting-row">
                  <span>
                    <strong>History limit</strong>
                    <small>Favorites, snippets, and grouped clips are always kept.</small>
                  </span>
                  <select
                    aria-label="History limit"
                    value={settings.historyLimit}
                    onChange={(e) => void changeLimit(Number(e.target.value))}
                  >
                    {[50, 100, 200, 500, 1000, 2000].map((n) => (
                      <option key={n} value={n}>
                        {n} clips
                      </option>
                    ))}
                  </select>
                </label>
                <label className="setting-row">
                  <span>
                    <strong>Float above other apps</strong>
                    <small>Keep the workspace within reach.</small>
                  </span>
                  <input
                    type="checkbox"
                    className="switch"
                    checked={props.floating}
                    onChange={(e) => props.setFloating(e.target.checked)}
                  />
                </label>
                <p className="privacy-note">
                  <ShieldCheck size={16} />
                  <span>
                    Data stays in this app’s local profile. No cloud, no telemetry.{" "}
                    {encryptedWorkspace
                      ? "Your workspace is password encrypted on disk."
                      : "Turn on encryption to protect notes and clips at rest."}
                  </span>
                </p>
              </section>
              <section className="settings-card">
                <h3>Cleanup & auto-lock</h3>
                <label className="setting-row">
                  <span>
                    <strong>Delete old clips</strong>
                    <small>Removes clips you have not copied again. Protected clips stay.</small>
                  </span>
                  <select
                    aria-label="Delete old clips"
                    value={settings.expireDays}
                    onChange={(e) => void changeExpiry(Number(e.target.value))}
                  >
                    {EXPIRY_DAYS.map((d) => (
                      <option key={d} value={d}>
                        {d ? `After ${d} ${d === 1 ? "day" : "days"}` : "Never"}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="setting-row">
                  <span>
                    <strong>Lock when idle</strong>
                    <small>
                      {encryptedWorkspace
                        ? "Locks after no keyboard or mouse use for this long."
                        : "Available once workspace encryption is on."}
                    </small>
                  </span>
                  <select
                    aria-label="Lock when idle"
                    disabled={!encryptedWorkspace}
                    value={settings.autoLockMinutes}
                    onChange={(e) => setSetting("autoLockMinutes", Number(e.target.value))}
                  >
                    {AUTO_LOCK_MINUTES.map((m) => (
                      <option key={m} value={m}>
                        {m ? `After ${m} min` : "Never"}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="setting-row">
                  <span>
                    <strong>Lock with Windows</strong>
                    <small>Lock the workspace when you lock your PC (Windows + L).</small>
                  </span>
                  <input
                    type="checkbox"
                    className="switch"
                    aria-label="Lock with Windows"
                    disabled={!encryptedWorkspace}
                    checked={settings.lockWithScreen}
                    onChange={(e) => setSetting("lockWithScreen", e.target.checked)}
                  />
                </label>
              </section>
              <section className="settings-card">
                <h3>Window & tray</h3>
                <p className="muted">
                  Closing the window keeps SnapNote in the system tray so Alt+X stays available;
                  press Alt+X again to hide quick access. Choose “Quit SnapNote” in the tray menu to
                  exit.
                </p>
              </section>
            </div>
            <div className="settings-column">
              <section className="settings-card">
                <h3>{encryptedWorkspace ? "Encrypted workspace" : "Protect local storage"}</h3>
                {encryptedWorkspace ? (
                  <button type="button" className="button" onClick={props.onLock}>
                    <Lock size={15} /> Lock workspace now
                  </button>
                ) : (
                  <>
                    <p className="muted">
                      AES-256-GCM encryption for notes, clips, and images. The password is needed at
                      every launch and cannot be recovered.
                    </p>
                    <div className="field-row">
                      {password("password", "New password", "At least 10 characters")}
                      {password("confirmation", "Confirm", "Repeat the workspace password")}
                    </div>
                    <button
                      type="button"
                      className="button"
                      disabled={busy}
                      onClick={() => void encrypt()}
                    >
                      <ShieldCheck size={15} />{" "}
                      {busy ? "Encrypting…" : "Enable workspace encryption"}
                    </button>
                  </>
                )}
              </section>
              <section className="settings-card">
                <h3>Backup & recovery</h3>
                <p className="muted">
                  Export everything to JSON. Import merges and never replaces existing notes.
                </p>
                <label className="field-label">
                  Backup password (optional)
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={backupPassword}
                    onChange={(e) => setBackupPassword(e.target.value)}
                    placeholder="10+ characters to encrypt; blank for plain JSON"
                  />
                </label>
                <div className="button-row">
                  <button
                    type="button"
                    className="button"
                    disabled={busy}
                    onClick={() => void exportBackup()}
                  >
                    <Download size={15} /> {busy ? "Preparing…" : "Export backup"}
                  </button>
                  <button
                    type="button"
                    className="button"
                    disabled={busy}
                    onClick={() => importRef.current?.click()}
                  >
                    <Upload size={15} /> Import backup
                  </button>
                </div>
                <input
                  ref={importRef}
                  type="file"
                  accept=".json,application/json"
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void importBackup(file);
                  }}
                />
              </section>
              <section className="settings-card" aria-label="Sync between your devices">
                <h3>Sync between your devices</h3>
                <p className="muted">
                  Over your own network—no cloud, no account. Everything sent is encrypted with
                  AES-256 using a passphrase you enter on each device.
                </p>
                <label className="field-label">
                  Sync passphrase
                  <input
                    type="password"
                    autoComplete="new-password"
                    aria-label="Sync passphrase"
                    placeholder="The same 10+ characters on every device"
                    value={passphrase}
                    onChange={(e) => savePassphrase(e.target.value)}
                  />
                  {passphrase.length > 0 && passphrase.length < 10 && (
                    <small className="inline-error">Use at least 10 characters.</small>
                  )}
                </label>
                <label className="setting-row">
                  <span>
                    <strong>Let my other devices sync with this one</strong>
                    <small>
                      {settings.syncHost && syncStatus.address
                        ? `On the other device, enter ${syncStatus.address}`
                        : "Windows may ask you to allow SnapNote on private networks."}
                    </small>
                  </span>
                  <input
                    type="checkbox"
                    className="switch"
                    aria-label="Allow sync with this device"
                    disabled={!native || !settings.syncSecret}
                    checked={settings.syncHost}
                    onChange={(e) => setSetting("syncHost", e.target.checked)}
                  />
                </label>
                <div className="field-row sync-row">
                  <label className="field-label">
                    Other device’s address
                    <input
                      aria-label="Other device address"
                      placeholder="e.g. 192.168.1.20"
                      value={settings.syncPeer}
                      maxLength={200}
                      onChange={(e) => setSetting("syncPeer", e.target.value.trim())}
                    />
                  </label>
                  <button
                    type="button"
                    className="button"
                    disabled={!native || syncStatus.busy || !settings.syncSecret}
                    onClick={() => void syncNow()}
                  >
                    <RefreshCw size={15} className={syncStatus.busy ? "spin" : ""} />
                    {syncStatus.busy ? "Syncing…" : "Sync now"}
                  </button>
                </div>
                <label className="setting-row">
                  <span>
                    <strong>Sync automatically</strong>
                    <small>Every 5 minutes while SnapNote is running.</small>
                  </span>
                  <input
                    type="checkbox"
                    className="switch"
                    aria-label="Sync automatically"
                    disabled={!native || !settings.syncPeer || !settings.syncSecret}
                    checked={settings.syncAuto}
                    onChange={(e) => setSetting("syncAuto", e.target.checked)}
                  />
                </label>
                {(syncStatus.error || syncStatus.last) && (
                  <p
                    className={syncStatus.error ? "inline-error" : "muted"}
                    role="status"
                    aria-label="Sync status"
                  >
                    {syncStatus.error || syncStatus.last}
                  </p>
                )}
              </section>
              <section className="settings-card">
                <h3>Text recognition (OCR)</h3>
                <p className="muted">
                  Languages to read in images, on this device. Choose only the ones you need—each
                  extra language makes recognition slower.
                </p>
                {typeof catalog === "string" ? (
                  <p className="inline-error">{catalog}</p>
                ) : (
                  <>
                    <div className="language-grid" role="group" aria-label="OCR languages">
                      {[
                        ...new Set([
                          ...settings.ocrLanguages,
                          ...installed.map((language) => language.code),
                        ]),
                      ].map((code) => {
                        const language = installed.find((l) => l.code === code);
                        return (
                          <div key={code} className="language-row">
                            <label className="check-label">
                              <input
                                type="checkbox"
                                checked={settings.ocrLanguages.includes(code)}
                                disabled={
                                  settings.ocrLanguages.length === 1 &&
                                  settings.ocrLanguages.includes(code)
                                }
                                onChange={(e) => toggleLanguage(code, e.target.checked)}
                              />
                              {languageName(code)}
                              {native && !language && <small>not installed</small>}
                            </label>
                            {language?.removable && (
                              <IconButton
                                label={`Remove ${languageName(code)}`}
                                icon={X}
                                size={13}
                                onClick={() => void dropLanguage(language)}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                    {available.length > 0 && (
                      <>
                        <h4 className="language-heading">Download more languages</h4>
                        <p className="muted">
                          Fetched once from the Tesseract project on GitHub and checked before use.
                          Nothing else leaves your device.
                        </p>
                        <div
                          className="language-grid"
                          role="group"
                          aria-label="Downloadable OCR languages"
                        >
                          {available.map((language) => {
                            const progress = downloads[language.code];
                            return (
                              <button
                                key={language.code}
                                type="button"
                                className="language-download"
                                disabled={progress !== undefined}
                                aria-label={`Download ${languageName(language.code)}`}
                                onClick={() => void fetchLanguage(language)}
                              >
                                <Download size={13} />
                                <span>{languageName(language.code)}</span>
                                <small>
                                  {progress === undefined
                                    ? megabytes(language.size)
                                    : `${Math.round(progress * 100)}%`}
                                </small>
                              </button>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </>
                )}
              </section>
              <section className="settings-card danger-zone">
                <h3>Clear recent history</h3>
                <p className="muted">
                  Removes unorganized clips. Favorites, snippets, grouped clips, and notes stay.
                </p>
                <button type="button" className="button danger" onClick={() => void clearHistory()}>
                  <Trash2 size={15} /> Clear recent history
                </button>
              </section>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
