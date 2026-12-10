import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { createBackup, readBackup } from "./backup";
import { syncMerge, type Workspace } from "./workspace";
import { errorText } from "./components/ui";

const native = isTauri();
const AUTO_MINUTES = 5;
export type SyncStatus = { address: string; last: string; error: string; busy: boolean };

/** Decrypt the other device's message with the shared passphrase. */
async function open(message: string, secret: string) {
  const parsed = (() => {
    try {
      return JSON.parse(message);
    } catch {
      return null;
    }
  })();
  if (typeof parsed?.error === "string") throw new Error(`The other device said: ${parsed.error}`);
  try {
    return await readBackup(message, secret);
  } catch (e) {
    throw new Error(
      errorText(e).startsWith("Unable to unlock")
        ? "The sync passphrase is different on the other device."
        : errorText(e),
    );
  }
}

/**
 * Sync over the local network: answer other devices while hosting is on,
 * and sync with the saved peer on demand or every few minutes.
 */
export function useSync(
  workspace: Workspace | null,
  latest: { current: Workspace | null },
  mutate: (fn: (w: Workspace) => Workspace) => void,
) {
  const [status, setStatus] = useState<SyncStatus>({
    address: "",
    last: "",
    error: "",
    busy: false,
  });
  const update = (change: Partial<SyncStatus>) => setStatus((s) => ({ ...s, ...change }));
  const settings = workspace?.settings;
  const hosting = Boolean(settings?.syncHost && settings.syncSecret);

  useEffect(() => {
    if (!native || !workspace) return;
    invoke<string | null>("sync_listen", { enabled: hosting })
      .then((address) => update({ address: address ?? "", error: "" }))
      .catch((e) => update({ error: errorText(e) }));
  }, [hosting, workspace === null]);

  useEffect(() => {
    if (!native) return;
    const subscription = listen<number>("sync-request", async ({ payload: id }) => {
      let reply: string;
      try {
        const w = latest.current;
        const secret = w?.settings.syncSecret;
        if (!w || !w.settings.syncHost || !secret)
          throw new Error("This device is not accepting sync right now.");
        const incoming = await open(await invoke<string>("sync_take", { id }), secret);
        const merged = syncMerge(w, incoming);
        mutate((current) => syncMerge(current, merged));
        reply = await createBackup(merged, secret);
        update({ last: `Synced at ${new Date().toLocaleTimeString()}`, error: "" });
      } catch (e) {
        reply = JSON.stringify({ error: errorText(e) });
        update({ error: errorText(e) });
      }
      await invoke("sync_reply", { id, payload: reply }).catch(() => {});
    });
    return () => void subscription.then((dispose) => dispose()).catch(() => {});
  }, [latest, mutate]);

  const busy = useRef(false);
  const syncNow = useCallback(async () => {
    const w = latest.current;
    if (!native || !w || busy.current) return;
    const { syncSecret: secret, syncPeer: peer } = w.settings;
    if (!secret || !peer) {
      update({ error: "Enter the passphrase and the other device's address first." });
      return;
    }
    busy.current = true;
    update({ busy: true, error: "" });
    try {
      const answer = await invoke<string>("sync_exchange", {
        address: peer,
        payload: await createBackup(w, secret),
      });
      const merged = await open(answer, secret);
      mutate((current) => syncMerge(current, merged));
      update({ last: `Synced with ${peer} at ${new Date().toLocaleTimeString()}` });
    } catch (e) {
      update({ error: errorText(e) });
    } finally {
      busy.current = false;
      update({ busy: false });
    }
  }, [latest, mutate]);

  const auto = Boolean(settings?.syncAuto && settings.syncPeer && settings.syncSecret);
  useEffect(() => {
    if (!native || !auto) return;
    const timer = window.setInterval(() => void syncNow(), AUTO_MINUTES * 60_000);
    return () => clearInterval(timer);
  }, [auto, syncNow]);

  return { status, syncNow };
}
