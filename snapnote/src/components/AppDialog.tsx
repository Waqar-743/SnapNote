import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, FolderPlus, Info, Pencil, Trash2, X } from "lucide-react";
import { IconButton } from "./ui";

const ICONS = {
  folder: FolderPlus,
  edit: Pencil,
  delete: Trash2,
  warning: AlertTriangle,
  info: Info,
};
type Common = {
  title: string;
  confirmLabel?: string;
  cancelLabel?: string;
  icon?: keyof typeof ICONS;
};
export type PromptOptions = Common & {
  description?: string;
  label?: string;
  placeholder?: string;
  defaultValue?: string;
  maxLength?: number;
};
export type ConfirmOptions = Common & {
  description: string;
  tone?: "primary" | "danger";
};
export type AlertOptions = ConfirmOptions;

type Pending =
  | {
      kind: "prompt";
      options: PromptOptions;
      resolve: (v: string | null) => void;
    }
  | { kind: "confirm"; options: ConfirmOptions; resolve: (v: boolean) => void }
  | { kind: "alert"; options: AlertOptions; resolve: () => void };
type Kind = Pending["kind"];
type Answer<K extends Kind> = Parameters<Extract<Pending, { kind: K }>["resolve"]>[0];
const CANCEL = { prompt: null, confirm: false, alert: undefined };

/** Promise-based, theme-matched replacements for prompt/confirm/alert. */
export function useAppDialog() {
  const [dialog, setDialog] = useState<Pending | null>(null);
  const [value, setValue] = useState("");
  const pending = useRef<Pending | null>(null);
  pending.current = dialog;

  const settle = useCallback((confirmed: boolean, input?: string) => {
    const active = pending.current;
    if (!active) return;
    pending.current = null;
    setDialog(null);
    const answer = confirmed
      ? { prompt: input ?? "", confirm: true, alert: undefined }[active.kind]
      : CANCEL[active.kind];
    (active.resolve as (v: unknown) => void)(answer);
  }, []);

  const open = useCallback(
    <K extends Kind>(kind: K) =>
      (options: Extract<Pending, { kind: K }>["options"]) => {
        settle(false);
        setValue((options as PromptOptions).defaultValue ?? "");
        return new Promise<Answer<K>>((resolve) =>
          setDialog({ kind, options, resolve } as Pending),
        );
      },
    [settle],
  );
  const { prompt, confirm, alert } = useMemo(
    () => ({
      prompt: open("prompt"),
      confirm: open("confirm"),
      alert: open("alert"),
    }),
    [open],
  );

  useEffect(() => {
    if (!dialog) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      settle(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [dialog, settle]);

  let dialogNode = null;
  if (dialog) {
    const { kind, options } = dialog;
    const danger = kind !== "prompt" && dialog.options.tone === "danger";
    const Icon = ICONS[options.icon ?? "info"];
    dialogNode = (
      <div className="app-dialog-backdrop" onClick={() => settle(false)}>
        <form
          className="app-dialog"
          role={kind === "prompt" ? "dialog" : "alertdialog"}
          aria-modal="true"
          aria-labelledby="app-dialog-title"
          onClick={(event) => event.stopPropagation()}
          onSubmit={(event) => {
            event.preventDefault();
            settle(true, value);
          }}
        >
          <header>
            <span className={`dialog-icon ${danger ? "danger" : ""}`}>
              <Icon size={18} />
            </span>
            <div>
              <h2 id="app-dialog-title">{options.title}</h2>
              {options.description && <p>{options.description}</p>}
            </div>
            <IconButton label="Close dialog" icon={X} onClick={() => settle(false)} />
          </header>
          {kind === "prompt" && (
            <label className="field-label">
              {dialog.options.label}
              <input
                autoFocus
                data-dialog-input
                value={value}
                maxLength={dialog.options.maxLength ?? 100}
                placeholder={dialog.options.placeholder}
                onChange={(event) => setValue(event.target.value)}
              />
            </label>
          )}
          <footer>
            {kind !== "alert" && (
              <button
                type="button"
                data-dialog-cancel
                className="button"
                onClick={() => settle(false)}
              >
                {options.cancelLabel ?? "Cancel"}
              </button>
            )}
            <button
              type="submit"
              data-dialog-confirm
              autoFocus={kind !== "prompt"}
              className={`button ${danger ? "danger-solid" : "primary"}`}
            >
              {options.confirmLabel ?? { prompt: "Save", confirm: "Confirm", alert: "OK" }[kind]}
            </button>
          </footer>
        </form>
      </div>
    );
  }
  return { isOpen: dialog !== null, prompt, confirm, alert, dialogNode };
}
