import { freshWorkspace, validNotes, validateWorkspace, type Workspace } from "./workspace";
import { decode, decryptRecord, encode, encryptRecord, keyFor } from "./backup";

const STORES = ["metadata", "clips", "notes"] as const;
const LEGACY = ["snapnote-tabs", "snapnote-active-tab", "snapnote-theme"];
let database: Promise<IDBDatabase> | undefined;
let saved: Workspace | undefined;
let writeQueue: Promise<void> = Promise.resolve();
let vaultKey: CryptoKey | null = null;
export let encryptedWorkspace = false;

function db() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("snapnote-workspace", 1);
    request.onupgradeneeded = () =>
      STORES.forEach((name) => request.result.createObjectStore(name));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      database = undefined;
      reject(request.error);
    };
    request.onblocked = () => reject(new Error("Close other SnapNote windows and try again."));
  });
  return database;
}
const requestValue = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
const commit = (tx: IDBTransaction, failure: string) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error(failure));
    tx.onabort = () => reject(tx.error ?? new Error(failure));
  });
/** Serialize every write so encryption changes never interleave with saves. */
const queue = (write: () => Promise<void>) => {
  const next = writeQueue.catch(() => {}).then(write);
  writeQueue = next;
  return next;
};
const seal = (value: unknown, key = vaultKey) =>
  key ? encryptRecord(value, key) : Promise.resolve(value);

export async function loadWorkspace(): Promise<Workspace> {
  const tx = (await db()).transaction([...STORES], "readonly");
  let [meta, clips, notes, vault] = await Promise.all([
    requestValue(tx.objectStore("metadata").get("workspace")),
    requestValue(tx.objectStore("clips").getAll()),
    requestValue(tx.objectStore("notes").getAll()),
    requestValue(tx.objectStore("metadata").get("vault")),
  ]);
  encryptedWorkspace = Boolean(vault);
  if (vault) {
    if (vault.version !== 1)
      throw new Error(
        "This workspace uses an unsupported encryption format. Keep its data and update SnapNote.",
      );
    const key = vaultKey;
    if (!key) throw new Error("WORKSPACE_LOCKED");
    try {
      meta = await decryptRecord(meta, key);
      clips = await Promise.all(clips.map((c) => decryptRecord(c, key)));
      notes = await Promise.all(notes.map((n) => decryptRecord(n, key)));
    } catch {
      throw new Error("Could not unlock the workspace. Check your password.");
    }
  }
  if (meta) {
    const { noteOrder, ...metadata } = meta;
    const byId = new Map(notes.map((n) => [n.id, n]));
    saved = validateWorkspace({
      ...metadata,
      clips: clips.sort((a, b) => b.updatedAt - a.updatedAt),
      notes: noteOrder.map((key: string) => byId.get(key)),
    });
    return saved;
  }
  const workspace = freshWorkspace();
  const legacy = localStorage.getItem("snapnote-tabs");
  if (legacy) {
    let legacyNotes: unknown;
    try {
      legacyNotes = JSON.parse(legacy);
    } catch {
      throw new Error(
        "Your original notes could not be read. Export the original data before resetting storage.",
      );
    }
    if (!validNotes(legacyNotes))
      throw new Error(
        "Your original notes have an unexpected format. They have been preserved for recovery.",
      );
    const active = localStorage.getItem("snapnote-active-tab");
    workspace.notes = legacyNotes;
    workspace.activeNoteId = legacyNotes.find((n) => n.id === active)?.id ?? legacyNotes[0].id;
  }
  workspace.settings.theme = localStorage.getItem("snapnote-theme") === "dark" ? "dark" : "light";
  await saveWorkspace(workspace);
  return workspace;
}

export function saveWorkspace(workspace: Workspace): Promise<void> {
  return queue(async () => {
    const database = await db();
    if (encryptedWorkspace && !vaultKey) throw new Error("Unlock your workspace before saving.");
    const { clips, notes, ...meta } = workspace;
    // Encrypt only changed entities before opening the short atomic transaction.
    const changes = [];
    for (const name of ["clips", "notes"] as const) {
      const previous = new Map((saved?.[name] ?? []).map((i) => [i.id, i]));
      const nextIds = new Set(workspace[name].map((i) => i.id));
      const puts = [];
      for (const item of workspace[name])
        if (previous.get(item.id) !== item) puts.push({ id: item.id, value: await seal(item) });
      const deletes = [...previous.keys()].filter((key) => !nextIds.has(key));
      changes.push({ name, puts, deletes });
    }
    const storedMeta = await seal({
      ...meta,
      noteOrder: notes.map((n) => n.id),
    });
    const tx = database.transaction([...STORES], "readwrite");
    tx.objectStore("metadata").put(storedMeta, "workspace");
    for (const { name, puts, deletes } of changes) {
      puts.forEach((p) => tx.objectStore(name).put(p.value, p.id));
      deletes.forEach((key) => tx.objectStore(name).delete(key));
    }
    await commit(tx, "Local storage is full or unavailable. Export a backup and free disk space.");
    saved = workspace;
  });
}

export async function unlockWorkspace(password: string) {
  const vault = await requestValue(
    (await db()).transaction("metadata").objectStore("metadata").get("vault"),
  );
  if (!vault || vault.version !== 1 || typeof vault.salt !== "string")
    throw new Error("The encrypted workspace header is unavailable.");
  vaultKey = await keyFor(password, decode(vault.salt));
  try {
    return await loadWorkspace();
  } catch (error) {
    vaultKey = null;
    throw error;
  }
}

export async function lockWorkspace() {
  await writeQueue;
  vaultKey = null;
  saved = undefined;
}

export function enableWorkspaceEncryption(workspace: Workspace, password: string) {
  return queue(async () => {
    if (password.length < 10)
      throw new Error("Use at least 10 characters for the workspace password.");
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await keyFor(password, salt);
    const { notes, clips, ...meta } = workspace;
    const storedMeta = await seal({ ...meta, noteOrder: notes.map((n) => n.id) }, key);
    const storedNotes = await Promise.all(notes.map((n) => seal(n, key)));
    const storedClips = await Promise.all(clips.map((c) => seal(c, key)));
    const tx = (await db()).transaction([...STORES], "readwrite");
    STORES.forEach((name) => tx.objectStore(name).clear());
    tx.objectStore("metadata").put({ version: 1, salt: encode(salt) }, "vault");
    tx.objectStore("metadata").put(storedMeta, "workspace");
    notes.forEach((n, i) => tx.objectStore("notes").put(storedNotes[i], n.id));
    clips.forEach((c, i) => tx.objectStore("clips").put(storedClips[i], c.id));
    await commit(tx, "Could not encrypt local storage. Your previous data is intact.");
    vaultKey = key;
    encryptedWorkspace = true;
    saved = workspace;
    // Enabling encryption explicitly removes preserved plaintext legacy copies.
    LEGACY.forEach((key) => localStorage.removeItem(key));
  });
}

/** The original pre-workspace notes, preserved for manual recovery. */
export const legacyExport = () =>
  JSON.stringify({
    tabs: localStorage.getItem(LEGACY[0]),
    activeTab: localStorage.getItem(LEGACY[1]),
    theme: localStorage.getItem(LEGACY[2]),
  });

export function download(filename: string, data: string) {
  const type = filename.endsWith(".md") ? "text/markdown" : "application/json";
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}
