export type ClipboardPayload = { type: "text" | "image"; data: string };
export type Note = { id: string; title: string; content: string };
export type Group = { id: string; name: string };
export type Clip = ClipboardPayload & {
  id: string;
  title: string;
  tags: string[];
  favorite: boolean;
  createdAt: number;
  updatedAt: number;
  folderId: string;
  sessionId: string;
  ocr: string;
  snippet: boolean;
  /** Short word that expands into this snippet in any app (Ctrl+Alt+E). */
  abbreviation?: string;
};
export type Settings = {
  capture: boolean;
  historyLimit: number;
  theme: "light" | "dark";
  /** Delete unprotected clips older than this many days (0 keeps them). */
  expireDays: number;
  /** Lock an encrypted workspace after this many idle minutes (0 never). */
  autoLockMinutes: number;
  /** Lock an encrypted workspace when the Windows session locks. */
  lockWithScreen: boolean;
  /** Tesseract languages used for OCR, e.g. ["eng", "urd"]. */
  ocrLanguages: string[];
};
export type Workspace = {
  version: 2;
  clips: Clip[];
  notes: Note[];
  activeNoteId: string;
  folders: Group[];
  sessions: Group[];
  settings: Settings;
};
export type View =
  | "all"
  | "favorites"
  | "text"
  | "image"
  | "notes"
  | "snippets"
  | `folder:${string}`
  | `session:${string}`;

export const id = () => crypto.randomUUID();
export const EXPIRY_DAYS = [0, 1, 7, 30, 90];
export const AUTO_LOCK_MINUTES = [0, 5, 15, 30, 60];
export const DEFAULT_SETTINGS: Settings = {
  capture: false,
  historyLimit: 200,
  theme: "light",
  expireDays: 0,
  autoLockMinutes: 0,
  lockWithScreen: false,
  ocrLanguages: ["eng"],
};
export const MAX_DATA_LENGTH = 12_000_000;
const MAX_HISTORY_BYTES = 80_000_000;
const TEMPLATE = /\{\{\s*([^{}]+?)\s*\}\}/g;
export const ABBREVIATION = /^[\p{L}\p{N}_-]{0,32}$/u;

export const imageData = (value: string) =>
  /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\r\n]+$/.test(value);
/** Visible text of note HTML, with block boundaries kept as spaces. */
export const plainText = (html: string) =>
  new DOMParser().parseFromString(
    html.replace(/<\/(p|h\d|li|blockquote|pre)>/g, " $&"),
    "text/html",
  ).body.textContent ?? "";
export const clipKind = (c: Clip) =>
  c.snippet
    ? "Snippet"
    : c.type === "image"
      ? "Image"
      : /^https?:\/\//.test(c.data)
        ? "Link"
        : "Text";
export const parseTags = (value: string) =>
  [
    ...new Set(
      value
        .split(",")
        .map((t) => t.trim().slice(0, 100))
        .filter(Boolean),
    ),
  ].slice(0, 20);
export const templateVariables = (text: string) => [
  ...new Set([...text.matchAll(TEMPLATE)].map((m) => m[1].trim())),
];
export const fillTemplate = (text: string, values: Record<string, string>) =>
  text.replace(TEMPLATE, (match, key: string) => values[key.trim()] ?? match);

/** Values for the built-in {{date}}, {{time}} and {{clipboard}} variables. */
export const builtinValues = (clipboard?: string, now = new Date()) => ({
  date: now.toLocaleDateString(),
  time: now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
  ...(clipboard === undefined ? {} : { clipboard }),
});

/** The text snippet whose abbreviation matches a typed word (ignoring case). */
export function findSnippet(clips: Clip[], word: string) {
  const key = word.trim().toLocaleLowerCase();
  return key
    ? clips.find(
        (c) => c.snippet && c.type === "text" && c.abbreviation?.toLocaleLowerCase() === key,
      )
    : undefined;
}

export function freshWorkspace(): Workspace {
  const note = { id: id(), title: "Untitled", content: "" };
  return {
    version: 2,
    clips: [],
    notes: [note],
    activeNoteId: note.id,
    folders: [],
    sessions: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

const uniqueIds = (items: { id: string }[]) =>
  new Set(items.map((x) => x.id)).size === items.length;
export function validNotes(value: unknown): value is Note[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= 2000 &&
    value.every(
      (n) =>
        n &&
        typeof n.id === "string" &&
        typeof n.title === "string" &&
        typeof n.content === "string" &&
        n.content.length <= MAX_DATA_LENGTH,
    ) &&
    uniqueIds(value)
  );
}
const validGroups = (g: unknown): g is Group[] =>
  Array.isArray(g) &&
  g.length <= 2000 &&
  g.every(
    (x) => x && typeof x.id === "string" && typeof x.name === "string" && x.name.length <= 200,
  ) &&
  uniqueIds(g);
const validClip = (c: Clip) =>
  c &&
  typeof c.id === "string" &&
  ["text", "image"].includes(c.type) &&
  typeof c.data === "string" &&
  c.data.length <= MAX_DATA_LENGTH &&
  (c.type !== "image" || imageData(c.data)) &&
  typeof c.title === "string" &&
  typeof c.ocr === "string" &&
  typeof c.favorite === "boolean" &&
  typeof c.snippet === "boolean" &&
  typeof c.folderId === "string" &&
  typeof c.sessionId === "string" &&
  Number.isFinite(c.createdAt) &&
  Number.isFinite(c.updatedAt) &&
  Array.isArray(c.tags) &&
  c.tags.every((t) => typeof t === "string" && t.length <= 100) &&
  (c.abbreviation === undefined ||
    (typeof c.abbreviation === "string" && ABBREVIATION.test(c.abbreviation)));

export function validateWorkspace(value: unknown): Workspace {
  const w = value as Workspace;
  // Settings added in later versions fall back to their defaults.
  const s = w?.settings && { ...DEFAULT_SETTINGS, ...w.settings };
  if (
    !w ||
    w.version !== 2 ||
    !validNotes(w.notes) ||
    !validGroups(w.folders) ||
    !validGroups(w.sessions) ||
    !Array.isArray(w.clips) ||
    w.clips.length > 10000 ||
    !w.clips.every(validClip) ||
    !uniqueIds(w.clips) ||
    !w.notes.some((n) => n.id === w.activeNoteId) ||
    !s ||
    typeof s.capture !== "boolean" ||
    !["light", "dark"].includes(s.theme) ||
    !Number.isInteger(s.historyLimit) ||
    s.historyLimit < 20 ||
    s.historyLimit > 2000 ||
    !EXPIRY_DAYS.includes(s.expireDays) ||
    !AUTO_LOCK_MINUTES.includes(s.autoLockMinutes) ||
    typeof s.lockWithScreen !== "boolean" ||
    !Array.isArray(s.ocrLanguages) ||
    !s.ocrLanguages.length ||
    s.ocrLanguages.length > 10 ||
    !s.ocrLanguages.every((l) => typeof l === "string" && /^\w{1,20}$/.test(l))
  )
    throw new Error(
      "This file is not a valid SnapNote workspace. Your current data has not been changed.",
    );
  return { ...w, settings: s };
}

export const protectedClip = (c: Clip) =>
  c.favorite || c.snippet || Boolean(c.folderId || c.sessionId);

/** Drop the oldest unorganized clips beyond the history count/size limits. */
export function pruneClips(clips: Clip[], limit: number) {
  let count = 0;
  let bytes = 0;
  return clips.filter((c) => {
    if (protectedClip(c)) return true;
    count += 1;
    bytes += c.data.length * 2;
    return count <= limit && bytes <= MAX_HISTORY_BYTES;
  });
}

/** Drop unprotected clips not used within the last `days` days. */
export function expireClips(clips: Clip[], days: number, now = Date.now()) {
  if (!days) return clips;
  const cutoff = now - days * 86_400_000;
  return clips.filter((c) => protectedClip(c) || c.updatedAt >= cutoff);
}

export function addClip(w: Workspace, payload: ClipboardPayload): Workspace {
  if (
    !payload.data ||
    payload.data.length > MAX_DATA_LENGTH ||
    (payload.type === "image" && !imageData(payload.data))
  )
    return w;
  const now = Date.now();
  const existing = w.clips.find((c) => c.type === payload.type && c.data === payload.data);
  if (existing)
    return {
      ...w,
      clips: [{ ...existing, updatedAt: now }, ...w.clips.filter((c) => c.id !== existing.id)],
    };
  const firstLine = payload.data.split("\n").find((s) => s.trim());
  const clip: Clip = {
    ...payload,
    id: id(),
    title: payload.type === "text" ? firstLine?.slice(0, 100) || "Text clip" : "Image clip",
    tags: [],
    favorite: false,
    createdAt: now,
    updatedAt: now,
    folderId: "",
    sessionId: "",
    ocr: "",
    snippet: false,
  };
  return {
    ...w,
    clips: pruneClips([clip, ...w.clips], w.settings.historyLimit),
  };
}

export function searchClips(clips: Clip[], query: string) {
  const words = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return clips;
  return clips.filter((c) => {
    const text = [c.title, c.type === "text" ? c.data : "", c.ocr, ...c.tags]
      .join(" ")
      .toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export function inView(c: Clip, view: View) {
  if (view === "favorites") return c.favorite;
  if (view === "text" || view === "image") return c.type === view;
  if (view === "snippets") return c.snippet;
  if (view.startsWith("folder:")) return c.folderId === view.slice(7);
  if (view.startsWith("session:")) return c.sessionId === view.slice(8);
  return true;
}

export function mergeWorkspace(current: Workspace, incoming: Workspace): Workspace {
  const groups = (a: Group[], b: Group[]) => {
    const merged = [...a];
    const mapping = new Map<string, string>();
    for (const group of b) {
      const match = merged.find((g) => g.name === group.name);
      const next = match ?? {
        ...group,
        id: merged.some((g) => g.id === group.id) ? id() : group.id,
      };
      if (!match) merged.push(next);
      mapping.set(group.id, next.id);
    }
    return { merged, mapping };
  };
  const folders = groups(current.folders, incoming.folders);
  const sessions = groups(current.sessions, incoming.sessions);
  // Imports never overwrite notes. Give a conflicting incoming note a fresh identity.
  const notes = [...current.notes];
  for (const note of incoming.notes)
    if (!notes.some((n) => n.title === note.title && n.content === note.content))
      notes.push({ ...note, id: id() });
  const clips = [...current.clips];
  for (const clip of incoming.clips) {
    const index = clips.findIndex((c) => c.type === clip.type && c.data === clip.data);
    const mine = clips[index];
    if (mine)
      clips[index] = {
        ...mine,
        favorite: mine.favorite || clip.favorite,
        snippet: mine.snippet || clip.snippet,
        tags: [...new Set([...mine.tags, ...clip.tags])],
        folderId: mine.folderId || folders.mapping.get(clip.folderId) || "",
        sessionId: mine.sessionId || sessions.mapping.get(clip.sessionId) || "",
        ocr: mine.ocr || clip.ocr,
      };
    else
      clips.push({
        ...clip,
        id: id(),
        folderId: folders.mapping.get(clip.folderId) ?? "",
        sessionId: sessions.mapping.get(clip.sessionId) ?? "",
      });
  }
  try {
    return validateWorkspace({
      ...current,
      notes,
      clips,
      folders: folders.merged,
      sessions: sessions.merged,
    });
  } catch {
    throw new Error(
      "This import would exceed the workspace capacity. Export a backup and remove unused items before importing. Your current data has not been changed.",
    );
  }
}
