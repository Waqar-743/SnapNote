import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Copy, Minus, Square, X } from "lucide-react";
import { errorText, IconButton } from "./ui";

const native = isTauri();
const INTERACTIVE = 'button, a, input, select, textarea, [role="button"], [data-no-drag]';
const EDGES = [
  "North",
  "South",
  "East",
  "West",
  "NorthWest",
  "NorthEast",
  "SouthWest",
  "SouthEast",
] as const;

export function useWindowChrome(onError: (message: string) => void) {
  const [maximized, setMaximized] = useState(false);
  const lastClick = useRef({ time: 0, x: 0, y: 0 });
  const report = useRef(onError);
  report.current = onError;
  const fail = useCallback((e: unknown) => report.current(errorText(e)), []);

  useEffect(() => {
    if (!native) return;
    const win = getCurrentWindow();
    const sync = () =>
      void win
        .isMaximized()
        .then(setMaximized)
        .catch(() => {}); // Ignore transient failures during teardown.
    sync();
    const pending = win.onResized(sync);
    return () => void pending.then((dispose) => dispose()).catch(() => {});
  }, []);

  const toggleMaximize = useCallback(() => {
    if (!native) return setMaximized((m) => !m);
    const win = getCurrentWindow();
    void win
      .toggleMaximize()
      .then(() => win.isMaximized())
      .then(setMaximized)
      .catch(fail);
  }, [fail]);

  const onTitleBarMouseDown = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      if ((event.target as HTMLElement).closest(INTERACTIVE)) return;
      event.preventDefault();
      const now = Date.now();
      const last = lastClick.current;
      const near = Math.hypot(event.screenX - last.x, event.screenY - last.y) <= 6;
      if (event.detail === 2 || (now - last.time <= 420 && near)) {
        lastClick.current = { time: 0, x: 0, y: 0 };
        return toggleMaximize();
      }
      lastClick.current = { time: now, x: event.screenX, y: event.screenY };
      if (native) void getCurrentWindow().startDragging().catch(fail);
    },
    [fail, toggleMaximize],
  );

  const call = (action: "minimize" | "close") => () => {
    if (native) void getCurrentWindow()[action]().catch(fail);
  };
  return {
    maximized,
    setMaximized,
    toggleMaximize,
    minimize: call("minimize"),
    close: call("close"),
    onTitleBarMouseDown,
  };
}

type Chrome = ReturnType<typeof useWindowChrome>;

export function WindowControls({ chrome }: { chrome: Chrome }) {
  const max = chrome.maximized;
  return (
    <div className="window-controls" role="group" aria-label="Window controls">
      <IconButton
        className="window-control"
        label="Minimize window"
        title="Minimize"
        icon={Minus}
        onClick={chrome.minimize}
      />
      <IconButton
        className="window-control"
        label={max ? "Restore window" : "Maximize window"}
        title={max ? "Restore" : "Maximize"}
        icon={max ? Copy : Square}
        size={max ? 13 : 12}
        onClick={chrome.toggleMaximize}
      />
      <IconButton
        className="window-control close"
        label="Close window"
        title="Close"
        icon={X}
        onClick={chrome.close}
      />
    </div>
  );
}

export function ResizeHandles({ maximized }: { maximized: boolean }) {
  if (!native || maximized) return null;
  return EDGES.map((edge) => (
    <div
      key={edge}
      className={`resize-handle edge-${edge.toLowerCase()}`}
      aria-hidden="true"
      onMouseDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        void getCurrentWindow()
          .startResizeDragging(edge)
          .catch(() => {});
      }}
    />
  ));
}
