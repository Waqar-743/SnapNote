import {
  lazy,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { LogicalSize } from "@tauri-apps/api/dpi";
import {
  ArrowRight,
  ArrowUpRight,
  Braces,
  Check,
  ClipboardList,
  FileText,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  Keyboard,
  Layers,
  Lock,
  Moon,
  NotebookPen,
  Pause,
  Pencil,
  Pin,
  Play,
  Plus,
  Settings,
  ShieldCheck,
  Star,
  Sun,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  addClip,
  builtinValues,
  expireClips,
  fillTemplate,
  findSnippet,
  forget,
  id,
  inView,
  searchClips,
  templateVariables,
  type Clip,
  type ClipboardPayload,
  type Note,
  type View,
  type Workspace,
} from "./workspace";
import {
  download,
  encryptedWorkspace,
  legacyExport,
  loadWorkspace,
  lockWorkspace,
  saveWorkspace,
  unlockWorkspace,
} from "./storage";
import { useAppDialog } from "./components/AppDialog";
import { recognizeText, setOcrLanguages } from "./ocr";
import { useSync } from "./sync";
import { ResizeHandles, useWindowChrome, WindowControls } from "./components/WindowChrome";
import Library, { type LibraryActions } from "./components/Library";
import SettingsPanel from "./components/SettingsPanel";
import type { Capture } from "./components/NotesWorkspace";
import { Brand, errorText, IconButton } from "./components/ui";

const NotesWorkspace = lazy(() => import("./components/NotesWorkspace"));
const ImageTools = lazy(() => import("./components/ImageTools"));
const native = isTauri();
const STARTER_KEY = "snapnote-starter";
const QUICK = { width: 560, height: 640 };
const LIBRARY: [View, string, LucideIcon][] = [
  ["all", "Clipboard", ClipboardList],
  ["favorites", "Favorites", Star],
  ["text", "Text clips", FileText],
  ["image", "Images", ImageIcon],
  ["notes", "Notes", Pencil],
  ["snippets", "Snippets", Braces],
];
const STEPS: [LucideIcon, string, string][] = [
  [
    ClipboardList,
    "Everything you copy, kept",
    "Text, links, and images land in a searchable history that lives only on this device.",
  ],
  [
    Keyboard,
    "One keystroke away",
    "Press Alt + X anywhere for a small quick-access window above your work.",
  ],
  [
    Folder,
    "Sort things your way",
    "Favorites, folders, tags, and sessions keep a project together. Snippets reuse words you type often.",
  ],
  [
    NotebookPen,
    "Notes with a real editor",
    "Headings, task lists, and code. Images can be cropped, annotated, pinned, and read with local OCR.",
  ],
  [
    ShieldCheck,
    "Private by default",
    "No account, no cloud, no telemetry. Optional AES-256 encryption protects the workspace at rest.",
  ],
];

function PinnedImage() {
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    invoke<string>("pinned_image")
      .then(setSrc)
      .catch((e) => setError(errorText(e)));
  }, []);
  return (
    <div className="pinned-image">
      {src ? (
        <img src={src} alt="Pinned clipboard image" />
      ) : (
        <p role="alert">{error || "Opening image…"}</p>
      )}
    </div>
  );
}

function Starter({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [Icon, title, text] = STEPS[step];
  const last = step === STEPS.length - 1;
  return (
    <div className="starter-backdrop" onClick={onDone}>
      <section
        className="starter-card"
        role="dialog"
        aria-modal="true"
        aria-label="Getting started with SnapNote"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="starter-icon">
          <Icon size={18} />
        </span>
        <h2>{title}</h2>
        <p>{text}</p>
        <footer>
          <button type="button" className="text-button" onClick={onDone}>
            Skip
          </button>
          <span className="starter-dots" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
            {STEPS.map((_, i) => (
              <i key={i} className={i === step ? "on" : ""} />
            ))}
          </span>
          <button
            autoFocus
            type="button"
            className="button primary"
            onClick={() => (last ? onDone() : setStep(step + 1))}
          >
            {last ? "Get started" : "Continue"}{" "}
            {last ? <Check size={14} /> : <ArrowRight size={14} />}
          </button>
        </footer>
      </section>
    </div>
  );
}

function DesktopWorkspace() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [loadError, setLoadError] = useState("");
  const [locked, setLocked] = useState(false);
  const [unlockPassword, setUnlockPassword] = useState("");
  const [saveState, setSaveState] = useState("Opening workspace…");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [view, setView] = useState<View>("all");
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [checked, setChecked] = useState<string[]>([]);
  const [limit, setLimit] = useState(200);
  const [drawer, setDrawer] = useState(false);
  const [panel, setPanel] = useState<"settings" | "help" | null>(null);
  const [quick, setQuick] = useState(true);
  const [starter, setStarter] = useState(() => localStorage.getItem(STARTER_KEY) !== "1");
  const [floating, setFloatingState] = useState(false);
  const [editingImage, setEditingImage] = useState<Clip | null>(null);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [capture, setCapture] = useState<Capture | null>(null);
  const chrome = useWindowChrome(setError);
  const dialog = useAppDialog();
  const locking = useRef(false);
  const latest = useRef(workspace);
  latest.current = workspace;
  const searchRef = useRef<HTMLInputElement>(null);
  const quickBounds = useRef<{ width: number; height: number } | null>(null);
  const quickWasMaximized = useRef(false);
  const dark = workspace?.settings.theme === "dark";

  const mutate = useCallback(
    (fn: (w: Workspace) => Workspace) => setWorkspace((w) => (w ? fn(w) : w)),
    [],
  );
  const sync = useSync(workspace, latest, mutate);
  const add = useCallback(
    (payload: ClipboardPayload) => mutate((w) => addClip(w, payload)),
    [mutate],
  );
  const run = async (action: () => Promise<void>) => {
    setError("");
    try {
      await action();
    } catch (e) {
      setError(errorText(e));
    }
  };
  const closeStarter = useCallback(() => {
    localStorage.setItem(STARTER_KEY, "1");
    setStarter(false);
  }, []);

  useEffect(() => {
    let disposed = false;
    loadWorkspace()
      .then((w) => !disposed && setWorkspace(w))
      .catch((e) => {
        if (disposed) return;
        if (errorText(e) === "WORKSPACE_LOCKED") setLocked(true);
        else setLoadError(errorText(e));
      });
    return () => {
      disposed = true;
    };
  }, []);
  useEffect(() => {
    if (!workspace) return;
    let current = true;
    setSaveState("Saving…");
    saveWorkspace(workspace)
      .then(() => current && setSaveState("Saved on this device"))
      .catch((e) => {
        if (!current) return;
        setSaveState("Save failed · export a backup");
        setError(errorText(e));
      });
    document.documentElement.classList.toggle("dark", workspace.settings.theme === "dark");
    return () => {
      current = false;
    };
  }, [workspace]);
  useEffect(() => {
    if (!workspace || !native) return;
    invoke("configure_capture", { enabled: workspace.settings.capture }).catch((e) =>
      setError(errorText(e)),
    );
  }, [workspace?.settings.capture]);
  useEffect(() => setLimit(200), [view, deferredQuery]);
  useEffect(() => {
    if (workspace) setOcrLanguages(workspace.settings.ocrLanguages);
  }, [workspace?.settings.ocrLanguages]);
  const expireDays = workspace?.settings.expireDays ?? 0;
  useEffect(() => {
    if (!expireDays) return;
    const sweep = () =>
      mutate((w) => {
        const clips = expireClips(w.clips, w.settings.expireDays);
        return clips.length === w.clips.length ? w : { ...w, clips };
      });
    sweep();
    const timer = window.setInterval(sweep, 10 * 60_000);
    return () => clearInterval(timer);
  }, [expireDays, mutate]);
  // Auto-lock uses system-wide idle time where the OS reports it, else app activity.
  const lastActivity = useRef(Date.now());
  const lockRef = useRef<() => void>(() => {});
  useEffect(() => {
    const bump = () => (lastActivity.current = Date.now());
    const events = ["pointerdown", "pointermove", "keydown", "wheel"];
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    return () => events.forEach((e) => window.removeEventListener(e, bump));
  }, []);
  const autoLock = workspace?.settings.autoLockMinutes ?? 0;
  useEffect(() => {
    if (!autoLock) return;
    const timer = window.setInterval(async () => {
      if (!encryptedWorkspace || !latest.current) return;
      const system = native ? await invoke<number | null>("idle_seconds").catch(() => null) : null;
      const idle = system ?? (Date.now() - lastActivity.current) / 1000;
      if (idle >= autoLock * 60) lockRef.current();
    }, 15_000);
    return () => clearInterval(timer);
  }, [autoLock]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!copiedId) return;
    const timer = window.setTimeout(() => setCopiedId(null), 1600);
    return () => clearTimeout(timer);
  }, [copiedId]);

  const toggleQuick = useCallback(
    async (enabled: boolean) => {
      try {
        if (native) {
          const win = getCurrentWindow();
          if (enabled) {
            quickWasMaximized.current = await win.isMaximized();
            if (quickWasMaximized.current) {
              await win.unmaximize();
              chrome.setMaximized(false);
            } else if (!quickBounds.current) {
              const [size, scale] = await Promise.all([win.innerSize(), win.scaleFactor()]);
              quickBounds.current = {
                width: size.width / scale,
                height: size.height / scale,
              };
            }
            await win.setSize(new LogicalSize(QUICK.width, QUICK.height));
          } else {
            const saved = quickBounds.current;
            quickBounds.current = null;
            // A fresh launch starts in the small window: widen to the standard
            // workspace instead of restoring a quick-sized bound.
            const small = !saved || saved.width <= 600 || saved.height <= 680;
            await win.setSize(
              new LogicalSize(small ? 1180 : saved.width, small ? 800 : saved.height),
            );
            if (quickWasMaximized.current) {
              quickWasMaximized.current = false;
              await win.maximize();
              chrome.setMaximized(true);
            }
          }
          await invoke("set_floating", { enabled: enabled || floating });
          await invoke("set_quick_access", { enabled });
        }
        setQuick(enabled);
        if (enabled) {
          setView("all");
          setDrawer(false);
          setSelectedId(null);
        }
        window.setTimeout(() => searchRef.current?.focus(), 50);
      } catch (e) {
        setError(errorText(e));
      }
    },
    [floating, chrome.setMaximized],
  );
  const quickHandler = useRef(toggleQuick);
  quickHandler.current = toggleQuick;
  const expandHandler = useRef((_word: string, _clipboard?: string) => {});

  useEffect(() => {
    if (!native) return;
    const subscriptions = [
      listen<ClipboardPayload>("clipboard-history", ({ payload }) => {
        if (!locking.current && latest.current?.settings.capture) add(payload);
      }),
      listen<ClipboardPayload>("clipboard-captured", ({ payload }) => {
        if (locking.current || !latest.current) return;
        add(payload);
        setCapture({ nonce: id(), payload });
        setView("notes");
      }),
      listen("quick-access", () => void quickHandler.current(true)),
      listen<{ word: string; clipboard: string | null }>("expand-request", ({ payload }) =>
        expandHandler.current(payload.word, payload.clipboard ?? undefined),
      ),
      listen("screen-locked", () => {
        if (encryptedWorkspace && latest.current?.settings.lockWithScreen) lockRef.current();
      }),
      listen("quit-requested", async () => {
        // Flush the last change before the tray's "Quit" exits the process.
        await (latest.current ? saveWorkspace(latest.current) : Promise.resolve()).catch(() => {});
        await invoke("quit_app");
      }),
      listen<string>("clipboard-warning", ({ payload }) => latest.current && setError(payload)),
      getCurrentWindow().onCloseRequested(async (event) => {
        event.preventDefault();
        try {
          if (latest.current) await saveWorkspace(latest.current);
          await invoke("finish_close");
        } catch (e) {
          setError(`Could not save before closing: ${errorText(e)}`);
        }
      }),
    ];
    subscriptions.forEach((s) => s.catch((e) => setError(errorText(e))));
    invoke<string[]>("native_status")
      .then((warnings) => warnings.length && setError(warnings.join("\n")))
      .catch((e) => setError(errorText(e)));
    return () => subscriptions.forEach((s) => void s.then((dispose) => dispose()).catch(() => {}));
  }, [add]);

  const overlay = dialog.isOpen || panel !== null || editingImage !== null || starter;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if (e.key === "Escape" && !dialog.isOpen) {
        if (editingImage) setEditingImage(null);
        else if (starter) closeStarter();
        else if (panel) setPanel(null);
        else if (drawer) setDrawer(false);
        else if (selectedId) setSelectedId(null);
        else if (document.activeElement === searchRef.current && query) setQuery("");
        else if (quick && native) void getCurrentWindow().hide();
      }
      // Keep keyboard focus inside the topmost modal surface.
      if (e.key === "Tab" && overlay) {
        const scope = dialog.isOpen ? ".app-dialog" : ".modal, .starter-card";
        const items = Array.from(
          document.querySelectorAll<HTMLElement>(
            scope
              .split(", ")
              .map(
                (s) =>
                  `${s} :is(a[href], button:not([disabled]), input:not([hidden]), select, textarea)`,
              )
              .join(", "),
          ),
        );
        const [first, last] = [items[0], items[items.length - 1]];
        if (!first) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    overlay,
    dialog.isOpen,
    editingImage,
    starter,
    closeStarter,
    panel,
    drawer,
    selectedId,
    query,
    quick,
  ]);

  const copyPayload = async (payload: ClipboardPayload) => {
    if (!native) throw new Error("Copying the system clipboard requires the desktop app.");
    await invoke("write_clipboard", { payload });
    setNotice("Copied. Paste it into any app.");
  };
  const navigate = (next: View) => {
    setView(next);
    setSelectedId(null);
    setChecked([]);
    setQuery("");
    setDrawer(false);
  };
  const setFloating = (enabled: boolean) =>
    run(async () => {
      if (native) await invoke("set_floating", { enabled: enabled || quick });
      setFloatingState(enabled);
      setNotice(enabled ? "Window pinned on top of other apps." : "Window unpinned from top.");
    });
  const createGroup = async (type: "folders" | "sessions", clipIds: string[] = []) => {
    const folder = type === "folders";
    const name = await dialog.prompt({
      title: folder ? "New folder" : "New session",
      description: folder
        ? "Keep related clips organized together in one place."
        : "Group a set of clips from a moment of research or work.",
      label: folder ? "Folder name" : "Session name",
      placeholder: folder ? "e.g. Project notes" : "e.g. Design review",
      confirmLabel: folder ? "Create folder" : "Create session",
      icon: "folder",
    });
    if (!name?.trim()) return;
    const group = { id: id(), name: name.trim().slice(0, 100) };
    const field = folder ? "folderId" : "sessionId";
    mutate((w) => ({
      ...w,
      [type]: [...w[type], group],
      clips: w.clips.map((c) => (clipIds.includes(c.id) ? { ...c, [field]: group.id } : c)),
    }));
    navigate(`${folder ? "folder" : "session"}:${group.id}`);
  };
  const lockNow = () =>
    run(async () => {
      if (!latest.current || locking.current) return;
      locking.current = true;
      try {
        if (native) {
          await invoke("configure_capture", { enabled: false });
          await invoke("close_pinned_images");
        }
        await saveWorkspace(latest.current!);
        await lockWorkspace();
        setWorkspace(null);
        setLocked(true);
        setPanel(null);
        setSelectedId(null);
        setChecked([]);
        setCapture(null);
        setEditingImage(null);
        setError("");
      } catch (e) {
        locking.current = false;
        if (native)
          await invoke("configure_capture", {
            enabled: Boolean(latest.current?.settings.capture),
          });
        throw e;
      }
    });

  lockRef.current = () => void lockNow();

  const exportNote = (note: Note, format: "markdown" | "pdf") =>
    void run(async () => {
      if (format === "pdf") {
        // The print stylesheet shows only the open note; choose "Save as PDF".
        if (native) await invoke("print_note");
        else window.print();
        return;
      }
      const { htmlToMarkdown } = await import("./markdown");
      const markdown = htmlToMarkdown(note.content, note.title);
      if (native)
        setNotice(
          `Note exported: ${await invoke<string>("export_file", { name: note.title, data: markdown })}`,
        );
      else {
        download(`${note.title || "SnapNote note"}.md`, markdown);
        setNotice("Note downloaded as Markdown.");
      }
    });
  /** A clip's data with any snippet {{variables}} filled in, or null if cancelled. */
  const fillClip = async (clip: Clip, clipboard?: string) => {
    if (!clip.snippet || clip.type !== "text") return clip.data;
    const text = fillTemplate(clip.data, builtinValues(clipboard));
    const values: Record<string, string> = {};
    for (const variable of templateVariables(text)) {
      const value = await dialog.prompt({
        title: "Fill template variable",
        description: `Enter a value for {{${variable}}} before copying.`,
        label: variable,
        placeholder: `Value for ${variable}`,
        confirmLabel: "Continue",
        maxLength: 5000,
        icon: "edit",
      });
      if (value === null) return null;
      values[variable] = value;
    }
    return fillTemplate(text, values);
  };
  /** Ctrl+Alt+E in another app: answer with the snippet for the typed word. */
  expandHandler.current = (word, clipboard) =>
    void run(async () => {
      const w = latest.current;
      const clip = w && !locking.current ? findSnippet(w.clips, word) : undefined;
      if (!clip) {
        await invoke("finish_expansion", { reply: "none" });
        if (w) setError(`No snippet has the abbreviation “${word.trim().slice(0, 40)}”.`);
        return;
      }
      const text = fillTemplate(clip.data, builtinValues(clipboard));
      if (!templateVariables(text).length) {
        await invoke("finish_expansion", { reply: { text } });
        return;
      }
      // Custom blanks need answers: keep the word selected, ask, then paste over it.
      await invoke("finish_expansion", { reply: "keep" });
      await invoke("reveal_window");
      const data = await fillClip({ ...clip, data: text });
      if (data !== null)
        await invoke("paste_to_app", { payload: { type: "text", data }, hide: true });
    });

  const actions: LibraryActions = {
    copyText: (data) => void run(() => copyPayload({ type: "text", data })),
    copyClip: (clip) =>
      void run(async () => {
        const data = await fillClip(clip);
        if (data === null) return;
        await copyPayload({ type: clip.type, data });
        setCopiedId(clip.id);
      }),
    pasteClip: (clip) =>
      void run(async () => {
        if (!native) throw new Error("Pasting into other apps requires the desktop app.");
        const data = await fillClip(clip);
        if (data === null) return;
        await invoke("paste_to_app", { payload: { type: clip.type, data }, hide: quick });
        setCopiedId(clip.id);
      }),
    patchClip: (clipId, patch) =>
      mutate((w) => ({
        ...w,
        clips: w.clips.map((c) => (c.id === clipId ? { ...c, ...patch, editedAt: Date.now() } : c)),
      })),
    removeClips: async (ids) => {
      const one = ids.length === 1 ? workspace?.clips.find((c) => c.id === ids[0]) : undefined;
      const image = one?.type === "image";
      const n = ids.length;
      const confirmed = await dialog.confirm({
        title: one
          ? `Delete ${image ? "image clip" : "this clip"}?`
          : `Delete ${n} selected clips?`,
        description: one
          ? `“${one.title}” will be removed from your clipboard library.`
          : "Selected clips will be permanently removed from your library.",
        confirmLabel: one ? "Delete" : `Delete ${n}`,
        tone: "danger",
        icon: "delete",
      });
      if (!confirmed) return;
      const doomed = new Set(ids);
      mutate((w) => ({
        ...w,
        clips: w.clips.filter((c) => !doomed.has(c.id)),
        removed: forget(w.removed, doomed),
      }));
      setSelectedId((s) => (s && doomed.has(s) ? null : s));
      setChecked((c) => c.filter((x) => !doomed.has(x)));
      setNotice(one ? (image ? "Image clip deleted." : "Clip deleted.") : `Deleted ${n} clips.`);
    },
    addToNote: (clip) => {
      // Reuses the capture hand-off: the note editor inserts it once mounted.
      setCapture({ nonce: id(), payload: { type: clip.type, data: clip.data } });
      setView("notes");
      setSelectedId(null);
      const note = workspace?.notes.find((n) => n.id === workspace.activeNoteId);
      setNotice(`Added to “${note?.title ?? "note"}”.`);
    },
    groupInSession: (ids) => void createGroup("sessions", ids),
    editImage: setEditingImage,
    pinImage: (clip) =>
      void run(async () => {
        await invoke("pin_image", { data: clip.data });
        setNotice("Image pinned above other windows.");
      }),
    runOcr: (clip) =>
      void run(async () => {
        setOcrBusy(true);
        try {
          const ocr = await recognizeText(clip.data);
          actions.patchClip(clip.id, { ocr });
          setNotice(ocr ? "Text extracted and searchable." : "No text detected in this image.");
        } finally {
          setOcrBusy(false);
        }
      }),
  };

  const clips = useMemo(
    () => searchClips(workspace?.clips ?? [], deferredQuery).filter((c) => inView(c, view)),
    [workspace?.clips, deferredQuery, view],
  );
  const counts = useMemo(() => {
    const counts = new Map<string, number>();
    const bump = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);
    for (const c of workspace?.clips ?? []) {
      for (const [v] of LIBRARY) if (v !== "notes" && inView(c, v)) bump(v);
      if (c.folderId) bump(c.folderId);
      if (c.sessionId) bump(c.sessionId);
    }
    return counts;
  }, [workspace?.clips]);

  const frame = (children: ReactNode) => (
    <div
      className={`app-frame splash ${native ? "frameless" : ""} ${chrome.maximized ? "maximized" : ""}`}
    >
      <ResizeHandles maximized={chrome.maximized} />
      <header className="titlebar" onMouseDown={chrome.onTitleBarMouseDown}>
        <Brand dark={document.documentElement.classList.contains("dark")} />
        <div className="titlebar-spacer" />
        <WindowControls chrome={chrome} />
      </header>
      {children}
    </div>
  );
  if (!workspace && locked)
    return frame(
      <form
        className="splash-card"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const loaded = await unlockWorkspace(unlockPassword);
            setWorkspace(loaded);
            setLocked(false);
            setUnlockPassword("");
            locking.current = false;
          });
        }}
      >
        <span className="splash-icon">
          <Lock size={26} />
        </span>
        <h1>Your workspace is locked</h1>
        <p>Enter your password to open your local notes and clips.</p>
        <input
          autoFocus
          type="password"
          className="unlock-input"
          autoComplete="current-password"
          aria-label="Workspace password"
          value={unlockPassword}
          onChange={(e) => setUnlockPassword(e.target.value)}
        />
        <button type="submit" className="button primary full">
          Unlock workspace
        </button>
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <small className="muted">
          This password cannot be recovered. Keep an encrypted backup.
        </small>
      </form>,
    );
  if (!workspace)
    return frame(
      <div className="splash-card">
        <span className="splash-icon">
          <ClipboardList size={26} />
        </span>
        <h1>SnapNote</h1>
        <p role={loadError ? "alert" : "status"}>{loadError || "Opening your workspace…"}</p>
        {loadError && (
          <div className="button-row">
            <button
              type="button"
              className="button"
              onClick={() => download("SnapNote-original-notes.json", legacyExport())}
            >
              Export original data
            </button>
            <button type="button" className="button" onClick={() => location.reload()}>
              Try again
            </button>
          </div>
        )}
      </div>,
    );

  const collectionType = view.startsWith("folder:")
    ? "folders"
    : view.startsWith("session:")
      ? "sessions"
      : null;
  const collection =
    collectionType && workspace[collectionType].find((g) => g.id === view.split(":")[1]);
  const title = LIBRARY.find(([v]) => v === view)?.[1] ?? collection?.name ?? "Collection";
  const selected = workspace.clips.find((c) => c.id === selectedId);
  const messages = (
    <>
      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <IconButton label="Dismiss error" icon={X} onClick={() => setError("")} />
        </div>
      )}
      {notice && (
        <div className="notice-banner" role="status">
          <Check size={15} />
          <span>{notice}</span>
        </div>
      )}
    </>
  );
  const editCollection = async (remove: boolean) => {
    if (!collection || !collectionType) return;
    const kind = collectionType === "folders" ? "folder" : "session";
    if (remove) {
      const ok = await dialog.confirm({
        title: `Remove “${collection.name}”?`,
        description:
          "This collection will be deleted, while its clips stay safely in your library.",
        confirmLabel: "Remove",
        tone: "danger",
        icon: "delete",
      });
      if (!ok) return;
      const field = kind === "folder" ? "folderId" : "sessionId";
      mutate((w) => ({
        ...w,
        [collectionType]: w[collectionType].filter((g) => g.id !== collection.id),
        removed: forget(w.removed, [collection.id]),
        clips: w.clips.map((c) =>
          c[field] === collection.id ? { ...c, [field]: "", editedAt: Date.now() } : c,
        ),
      }));
      return navigate("all");
    }
    const name = await dialog.prompt({
      title: `Rename ${kind}`,
      description: "Give this collection a clear name.",
      label: "Collection name",
      defaultValue: collection.name,
      confirmLabel: "Save name",
      icon: "edit",
    });
    if (!name?.trim()) return;
    mutate((w) => ({
      ...w,
      [collectionType]: w[collectionType].map((g) =>
        g.id === collection.id ? { ...g, name: name.trim().slice(0, 100) } : g,
      ),
    }));
  };
  const groupNav = (type: "folders" | "sessions", Icon: LucideIcon, hint: string) => (
    <section className="nav-section">
      <div className="group-heading">
        {type === "folders" ? "Folders" : "Sessions"}
        <IconButton
          className="small"
          label={type === "folders" ? "New folder" : "New session"}
          icon={Plus}
          size={14}
          onClick={() => void createGroup(type)}
        />
      </div>
      {workspace[type].map((g) => {
        const target: View = `${type === "folders" ? "folder" : "session"}:${g.id}`;
        return (
          <button
            key={g.id}
            type="button"
            className={`nav-item ${view === target ? "selected" : ""}`}
            onClick={() => navigate(target)}
          >
            <Icon size={15} />
            <span>{g.name}</span>
            <small>{counts.get(g.id) ?? 0}</small>
          </button>
        );
      })}
      {!workspace[type].length && <p className="sidebar-hint">{hint}</p>}
    </section>
  );
  const capturing = workspace.settings.capture;
  const toggleCapture = () =>
    mutate((w) => ({
      ...w,
      settings: { ...w.settings, capture: !w.settings.capture },
    }));

  return (
    <div
      className={`workspace-shell ${quick ? "quick-mode" : ""} ${native ? "frameless" : ""} ${chrome.maximized ? "maximized" : ""} ${drawer ? "drawer-open" : ""}`}
    >
      <ResizeHandles maximized={chrome.maximized} />
      <header className="titlebar" onMouseDown={chrome.onTitleBarMouseDown}>
        <Brand dark={dark} />
        <div className="titlebar-spacer" />
        <span className="local-badge">
          <ShieldCheck size={13} /> {native ? "On this device" : "Browser preview"}
        </span>
        <IconButton
          className={floating ? "active" : ""}
          label={floating ? "Unpin from top" : "Keep window on top"}
          title={floating ? "Pinned on top (click to unpin)" : "Keep on top"}
          aria-pressed={floating}
          icon={Pin}
          onClick={() => void setFloating(!floating)}
        />
        <IconButton
          label="Settings and privacy"
          icon={Settings}
          onClick={() => setPanel("settings")}
        />
        <IconButton label="Keyboard shortcuts" icon={Keyboard} onClick={() => setPanel("help")} />
        <IconButton
          label="Toggle theme"
          title={dark ? "Switch to light mode" : "Switch to dark mode"}
          icon={dark ? Sun : Moon}
          onClick={() =>
            mutate((w) => ({
              ...w,
              settings: { ...w.settings, theme: dark ? "light" : "dark" },
            }))
          }
        />
        <span className="titlebar-divider" />
        <WindowControls chrome={chrome} />
      </header>
      <div className="shell-body">
        <div className="drawer-backdrop" aria-hidden="true" onClick={() => setDrawer(false)} />
        <aside className="sidebar" aria-label="Collections">
          <nav className="nav-section" aria-label="Library">
            <div className="group-heading">Library</div>
            {LIBRARY.map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                className={`rail-button ${view === key ? "selected" : ""}`}
                aria-label={label}
                aria-pressed={view === key}
                title={label}
                onClick={() => navigate(key)}
              >
                <Icon size={17} />
                <span>{label}</span>
                <small>{key === "notes" ? workspace.notes.length : (counts.get(key) ?? 0)}</small>
              </button>
            ))}
          </nav>
          <button
            type="button"
            className={`rail-button drawer-toggle ${drawer ? "selected" : ""}`}
            aria-label="Folders and sessions"
            aria-expanded={drawer}
            title="Folders & sessions"
            onClick={() => setDrawer(!drawer)}
          >
            {drawer ? <X size={17} /> : <FolderOpen size={17} />}
          </button>
          <div className="sidebar-groups">
            {groupNav("folders", Folder, "Keep a project’s clips together.")}
            {groupNav("sessions", Layers, "Group a moment of research.")}
          </div>
          <div className="sidebar-bottom">
            <div className={`capture-card ${capturing ? "live" : ""}`}>
              <span className="status-dot" />
              <span>
                <strong>{capturing ? "Capture is on" : "Capture is paused"}</strong>
                <small>{capturing ? "Text & images, saved locally" : "Ready when you are"}</small>
              </span>
              <IconButton
                label={capturing ? "Pause capture" : "Enable capture"}
                icon={capturing ? Pause : Play}
                size={15}
                disabled={!native}
                onClick={toggleCapture}
              />
            </div>
            <button type="button" className="nav-item" onClick={() => setPanel("settings")}>
              <Settings size={16} />
              <span>Settings & privacy</span>
            </button>
          </div>
        </aside>
        <main className={`workspace-main view-${view === "notes" ? "notes" : "clips"}`}>
          <header className="page-heading">
            <div className="title-block">
              <p className="eyebrow">
                {view === "notes" ? "Write it down" : "Your ideas, within reach"}
              </p>
              <div className="title-row">
                <h1>{quick ? "Quick access" : title}</h1>
                {collection && (
                  <>
                    <IconButton
                      label="Rename collection"
                      icon={Pencil}
                      size={15}
                      onClick={() => void editCollection(false)}
                    />
                    <IconButton
                      className="danger"
                      label="Remove collection"
                      icon={Trash2}
                      size={15}
                      onClick={() => void editCollection(true)}
                    />
                  </>
                )}
              </div>
              <p className="subtitle">
                {view === "notes"
                  ? "Think a little further. Your notes live here."
                  : view === "snippets"
                    ? "Useful words, ready to reuse. Add {{variables}} for templates."
                    : "Everything you copy. Ready for what’s next."}
              </p>
            </div>
            <div className="heading-actions">
              <button type="button" className="button" onClick={() => void toggleQuick(!quick)}>
                {quick ? (
                  <>
                    Open workspace <ArrowUpRight size={15} />
                  </>
                ) : (
                  <>
                    <Keyboard size={15} /> Quick access <kbd>Alt X</kbd>
                  </>
                )}
              </button>
              <button
                type="button"
                className="button primary"
                disabled={!native}
                onClick={() =>
                  void run(async () => {
                    add(await invoke<ClipboardPayload>("read_clipboard"));
                    setNotice("Clipboard saved.");
                  })
                }
              >
                <Plus size={16} /> Capture now
              </button>
            </div>
          </header>
          {!panel && !editingImage && messages}
          {view === "notes" ? (
            <Suspense fallback={<p className="muted">Opening editor…</p>}>
              <NotesWorkspace
                workspace={workspace}
                mutate={mutate}
                searchRef={searchRef}
                onSelect={(activeNoteId) => {
                  setCapture(null);
                  mutate((w) => ({ ...w, activeNoteId }));
                }}
                capture={capture}
                onCaptureConsumed={() => setCapture(null)}
                onClip={(payload) => {
                  add(payload);
                  setNotice("Saved to your clipboard library.");
                }}
                onConfirm={dialog.confirm}
                onAlert={dialog.alert}
                onExport={exportNote}
              />
            </Suspense>
          ) : (
            <Library
              workspace={workspace}
              clips={clips}
              limit={limit}
              onMore={() => setLimit((l) => l + 200)}
              query={query}
              setQuery={setQuery}
              searchRef={searchRef}
              selected={selected}
              select={setSelectedId}
              checked={checked}
              setChecked={setChecked}
              copiedId={copiedId}
              ocrBusy={ocrBusy}
              actions={actions}
              quick={quick}
              keyboard={!overlay}
            />
          )}
        </main>
      </div>
      <footer className="status-bar">
        <span className={`status-dot ${capturing ? "live" : ""}`} />
        <span>{capturing ? "Capturing clipboard" : "Capture paused"}</span>
        <button type="button" onClick={() => setPanel("settings")}>
          Privacy controls
        </button>
        <span className="status-spacer" />
        <span>{saveState}</span>
      </footer>
      {panel && (
        <SettingsPanel
          mode={panel}
          onClose={() => setPanel(null)}
          messages={messages}
          latest={latest}
          setWorkspace={setWorkspace}
          mutate={mutate}
          run={run}
          notify={setNotice}
          confirm={dialog.confirm}
          floating={floating}
          setFloating={(enabled) => void setFloating(enabled)}
          onLock={() => void lockNow()}
          sync={sync}
          onCleared={() => {
            setChecked([]);
            setSelectedId(null);
          }}
        />
      )}
      {editingImage && (
        <Suspense fallback={<div className="modal-backdrop" />}>
          <ImageTools
            src={editingImage.data}
            onClose={() => setEditingImage(null)}
            onSave={(data) => {
              add({ type: "image", data });
              setEditingImage(null);
              setNotice("Edited image saved as a new clip.");
            }}
          />
        </Suspense>
      )}
      {starter && <Starter onDone={closeStarter} />}
      {dialog.dialogNode}
    </div>
  );
}

export default function App() {
  return new URLSearchParams(location.search).has("pin") ? <PinnedImage /> : <DesktopWorkspace />;
}
