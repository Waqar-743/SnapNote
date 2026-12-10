import { lazy, Suspense, useEffect, useRef, useState, type RefObject } from "react";
import {
  Braces,
  Check,
  ClipboardList,
  ClipboardPaste,
  Copy,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  Layers,
  Link2,
  List,
  NotebookPen,
  Pencil,
  Pin,
  ScanText,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { ABBREVIATION, clipKind, parseTags, type Clip, type Workspace } from "../workspace";
import { IconButton } from "./ui";

const Code = lazy(() => import("./Code"));
const KIND_ICONS = {
  Text: FileText,
  Link: Link2,
  Image: ImageIcon,
  Snippet: Braces,
};
const dateFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});

export type LibraryActions = {
  copyClip: (clip: Clip) => void;
  pasteClip: (clip: Clip) => void;
  addToNote: (clip: Clip) => void;
  copyText: (text: string) => void;
  patchClip: (clipId: string, patch: Partial<Clip>) => void;
  removeClips: (ids: string[]) => void;
  groupInSession: (ids: string[]) => void;
  runOcr: (clip: Clip) => void;
  editImage: (clip: Clip) => void;
  pinImage: (clip: Clip) => void;
};
type Props = {
  workspace: Workspace;
  clips: Clip[];
  limit: number;
  onMore: () => void;
  query: string;
  setQuery: (query: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  selected?: Clip;
  select: (id: string | null) => void;
  checked: string[];
  setChecked: (fn: (ids: string[]) => string[]) => void;
  copiedId: string | null;
  ocrBusy: boolean;
  actions: LibraryActions;
  /** Compact quick-access window: Enter pastes into the previous app. */
  quick: boolean;
  /** False while a dialog or panel owns the keyboard. */
  keyboard: boolean;
  cursor?: number;
};

const typing = (el: Element | null) =>
  el instanceof HTMLTextAreaElement ||
  el instanceof HTMLSelectElement ||
  (el instanceof HTMLInputElement && el.type !== "checkbox") ||
  (el instanceof HTMLElement && el.isContentEditable);

export default function Library(props: Props) {
  const { clips, query, setQuery, checked, setChecked, actions, selected } = props;
  const [list, setList] = useState(false);
  const picked = props.workspace.clips.filter((c) => checked.includes(c.id));
  const { quick, keyboard, limit, select } = props;
  // Quick access highlights the best match so Enter acts on it immediately.
  const [cursor, setCursor] = useState(quick ? 0 : -1);
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => setCursor(quick ? 0 : -1), [query, quick, clips.length]);
  useEffect(() => {
    grid.current
      ?.querySelector(".clip-card.cursor")
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [cursor]);
  useEffect(() => {
    if (!keyboard) return;
    const onKey = (e: KeyboardEvent) => {
      const active = document.activeElement;
      const inSearch = active === props.searchRef.current;
      if (typing(active) && !inSearch) return;
      // Enter on a focused button belongs to that button; arrows still move.
      const free = inSearch || !active || active === document.body;
      if (!free && !active?.closest(".clip-grid")) return;
      const shown = Math.min(clips.length, limit);
      if (!shown) return;
      const cards = Array.from(grid.current?.children ?? []) as HTMLElement[];
      const columns = Math.max(1, cards.filter((c) => c.offsetTop === cards[0]?.offsetTop).length);
      const move = (to: number) => {
        e.preventDefault();
        setCursor(Math.max(0, Math.min(shown - 1, to)));
      };
      const act = (index: number, copyOnly = false) => {
        const clip = clips[index];
        if (!clip) return;
        e.preventDefault();
        if (copyOnly) actions.copyClip(clip);
        else if (quick || e.ctrlKey || e.metaKey) actions.pasteClip(clip);
        else select(clip.id);
      };
      const at = Math.max(cursor, 0);
      const digit = /^[1-9]$/.test(e.key) ? Number(e.key) - 1 : -1;
      if (e.key === "ArrowDown") move(cursor < 0 ? 0 : at + columns);
      else if (e.key === "ArrowUp") move(at - columns);
      else if (e.key === "ArrowRight" && !inSearch) move(at + 1);
      else if (e.key === "ArrowLeft" && !inSearch) move(at - 1);
      else if (e.key === "Home" && !inSearch) move(0);
      else if (e.key === "End" && !inSearch) move(shown - 1);
      else if (!free) return;
      else if (e.key === "Enter" && cursor >= 0) act(cursor, e.shiftKey);
      else if (digit >= 0 && (e.ctrlKey || e.metaKey || !inSearch) && !e.altKey)
        act(digit, e.shiftKey && !quick);
      else if (e.key === "Delete" && !inSearch && cursor >= 0) {
        e.preventDefault();
        actions.removeClips([clips[cursor].id]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keyboard, clips, limit, cursor, quick, actions, select, props.searchRef]);
  return (
    <>
      <div className="library-toolbar">
        <label className="search-field">
          <Search size={16} />
          <input
            ref={props.searchRef}
            aria-label="Search clips"
            placeholder="Search clips, tags, or text in images…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query ? (
            <IconButton
              className="small"
              label="Clear search"
              icon={X}
              onClick={() => setQuery("")}
            />
          ) : (
            <kbd>Ctrl K</kbd>
          )}
        </label>
        <span className="result-count">
          {clips.length} {clips.length === 1 ? "clip" : "clips"}
        </span>
        <div className="segmented" role="group" aria-label="Layout">
          <IconButton
            label="Grid view"
            icon={LayoutGrid}
            className={list ? "" : "on"}
            aria-pressed={!list}
            onClick={() => setList(false)}
          />
          <IconButton
            label="List view"
            icon={List}
            className={list ? "on" : ""}
            aria-pressed={list}
            onClick={() => setList(true)}
          />
        </div>
      </div>
      {quick && clips.length > 0 && (
        <p className="quick-hint" aria-label="Keyboard shortcuts">
          <kbd>↑↓</kbd> choose · <kbd>Enter</kbd> paste into app · <kbd>Shift Enter</kbd> copy ·{" "}
          <kbd>Ctrl 1–9</kbd> pick · <kbd>Esc</kbd> hide
        </p>
      )}
      {checked.length > 0 && (
        <div className="selection-bar">
          <strong>{checked.length} selected</strong>
          <button
            type="button"
            className="text-button"
            disabled={picked.some((c) => c.type !== "text")}
            onClick={() => actions.copyText(picked.map((c) => c.data).join("\n\n"))}
          >
            <Copy size={14} /> Copy text together
          </button>
          <button
            type="button"
            className="text-button"
            onClick={() => actions.groupInSession(checked)}
          >
            <Layers size={14} /> Group in session
          </button>
          <button
            type="button"
            className="text-button danger"
            onClick={() => actions.removeClips(checked)}
          >
            <Trash2 size={14} /> Delete selected
          </button>
          <button type="button" className="text-button" onClick={() => setChecked(() => [])}>
            Clear selection
          </button>
        </div>
      )}
      <div className={`library-body ${selected ? "with-details" : ""}`}>
        <div className="clip-scroll">
          {clips.length ? (
            <div className={`clip-grid ${list ? "list-view" : ""}`} ref={grid}>
              {clips.slice(0, props.limit).map((clip, index) => (
                <ClipCard key={clip.id} clip={clip} index={index} {...props} cursor={cursor} />
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <span className="empty-icon">
                <ClipboardList size={30} />
              </span>
              <h2>{query ? "No clips found" : "A clear space for your next idea"}</h2>
              <p>
                {query
                  ? "Try a different word, title, or tag."
                  : "Copy text or an image to keep a private, searchable history right on this device."}
              </p>
              <small className="pill">
                <ShieldCheck size={13} /> Private by default · No account · No cloud upload
              </small>
            </div>
          )}
          {clips.length > props.limit && (
            <button type="button" className="button load-more" onClick={props.onMore}>
              Load more clips ({clips.length - props.limit} remaining)
            </button>
          )}
        </div>
        {selected && <DetailPane key={selected.id} clip={selected} {...props} />}
      </div>
    </>
  );
}

function ClipCard({
  clip,
  index,
  cursor,
  quick,
  selected,
  select,
  checked,
  setChecked,
  copiedId,
  actions,
}: Props & { clip: Clip; index: number }) {
  const kind = clipKind(clip);
  const KindIcon = KIND_ICONS[kind];
  const image = clip.type === "image";
  const isChecked = checked.includes(clip.id);
  const title = clip.title || "Untitled clip";
  return (
    <article
      className={`clip-card kind-${kind.toLowerCase()} ${selected?.id === clip.id ? "chosen" : ""} ${isChecked ? "checked" : ""} ${cursor === index ? "cursor" : ""}`}
      aria-current={cursor === index || undefined}
    >
      <header className="clip-meta">
        <input
          type="checkbox"
          aria-label={`Select ${title}`}
          checked={isChecked}
          onChange={(e) =>
            setChecked((ids) =>
              e.target.checked ? [...ids, clip.id] : ids.filter((x) => x !== clip.id),
            )
          }
        />
        <span className="type-badge">
          <KindIcon size={12} /> {kind}
        </span>
        {quick && index < 9 && (
          <kbd className="clip-number" title={`Ctrl + ${index + 1}`}>
            {index + 1}
          </kbd>
        )}
        <IconButton
          className={`small star ${clip.favorite ? "favorite" : ""}`}
          label={clip.favorite ? "Remove favorite" : "Add favorite"}
          aria-pressed={clip.favorite}
          icon={Star}
          size={15}
          onClick={() => actions.patchClip(clip.id, { favorite: !clip.favorite })}
        />
      </header>
      <button
        type="button"
        className="clip-preview"
        aria-label={`Open ${title}`}
        onClick={() => select(clip.id)}
      >
        {image ? (
          <img src={clip.data} alt={title} loading="lazy" />
        ) : (
          <Suspense fallback={<pre>{clip.data.slice(0, 650)}</pre>}>
            <Code text={clip.data.slice(0, 650)} />
          </Suspense>
        )}
      </button>
      <footer className="clip-card-footer">
        <button type="button" className="clip-title" onClick={() => select(clip.id)}>
          {title}
        </button>
        <IconButton
          className={copiedId === clip.id ? "copied" : ""}
          label={`Copy ${title}`}
          title={copiedId === clip.id ? "Copied" : "Copy clip"}
          icon={copiedId === clip.id ? Check : Copy}
          size={15}
          onClick={() => actions.copyClip(clip)}
        />
        <IconButton
          className="danger"
          label={`${image ? "Delete image clip" : "Delete clip"}: ${title}`}
          title={image ? "Delete image clip" : "Delete clip"}
          icon={Trash2}
          size={15}
          onClick={() => actions.removeClips([clip.id])}
        />
      </footer>
      <div className="clip-bottom">
        <span>{dateFormat.format(clip.updatedAt)}</span>
        {clip.snippet && clip.abbreviation && (
          <code className="abbr" title="Abbreviation: type it, then press Ctrl+Alt+E">
            {clip.abbreviation}
          </code>
        )}
        <span>
          {clip.tags
            .slice(0, 2)
            .map((t) => `#${t}`)
            .join(" ")}
        </span>
      </div>
    </article>
  );
}

function DetailPane({
  clip,
  workspace,
  select,
  copiedId,
  ocrBusy,
  actions,
}: Props & { clip: Clip }) {
  // Keep the typed text while committing parsed tags on every change, so
  // tags survive closing the pane without a blur event.
  const [tags, setTags] = useState(clip.tags.join(", "));
  useEffect(() => {
    if (parseTags(tags).join() !== clip.tags.join()) setTags(clip.tags.join(", "));
    // Only resync when tags change elsewhere (for example, by an import).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip.tags]);
  const patch = (change: Partial<Clip>) => actions.patchClip(clip.id, change);
  const groupSelect = (
    field: "folderId" | "sessionId",
    groups: Workspace["folders"],
    none: string,
  ) => (
    <select value={clip[field]} onChange={(e) => patch({ [field]: e.target.value })}>
      <option value="">{none}</option>
      {groups.map((g) => (
        <option key={g.id} value={g.id}>
          {g.name}
        </option>
      ))}
    </select>
  );
  return (
    <aside className="detail-pane" aria-label="Clip details">
      <div className="detail-heading">
        <strong>Clip details</strong>
        <IconButton label="Close details" icon={X} onClick={() => select(null)} />
      </div>
      <label className="field-label">
        Title
        <input value={clip.title} onChange={(e) => patch({ title: e.target.value })} />
      </label>
      {clip.type === "image" ? (
        <img className="detail-image" src={clip.data} alt={clip.title} />
      ) : (
        <textarea
          className="detail-text"
          aria-label="Clip text"
          value={clip.data}
          onChange={(e) => patch({ data: e.target.value })}
        />
      )}
      <div className="copy-row">
        <button type="button" className="button primary" onClick={() => actions.copyClip(clip)}>
          {copiedId === clip.id ? <Check size={15} /> : <Copy size={15} />}
          {copiedId === clip.id
            ? "Copied to clipboard"
            : `Copy ${clip.snippet ? "template" : "clip"}`}
        </button>
        <button
          type="button"
          className="button"
          title="Paste into the app you were using (Enter in quick access)"
          onClick={() => actions.pasteClip(clip)}
        >
          <ClipboardPaste size={15} /> Paste into app
        </button>
      </div>
      <button type="button" className="text-button" onClick={() => actions.addToNote(clip)}>
        <NotebookPen size={14} /> Add to “
        {workspace.notes.find((n) => n.id === workspace.activeNoteId)?.title}”
      </button>
      {clip.type === "image" && (
        <div className="image-action-grid">
          <button
            type="button"
            className="button"
            disabled={ocrBusy}
            onClick={() => actions.runOcr(clip)}
          >
            <ScanText size={14} /> {ocrBusy ? "Reading…" : "Extract text"}
          </button>
          <button type="button" className="button" onClick={() => actions.editImage(clip)}>
            <Pencil size={14} /> Edit image
          </button>
          <button type="button" className="button" onClick={() => actions.pinImage(clip)}>
            <Pin size={14} /> Pin to screen
          </button>
        </div>
      )}
      {clip.ocr && (
        <label className="field-label">
          Extracted text
          <textarea
            aria-label="Extracted text"
            value={clip.ocr}
            onChange={(e) => patch({ ocr: e.target.value })}
          />
          <button type="button" className="text-button" onClick={() => actions.copyText(clip.ocr)}>
            <Copy size={13} /> Copy extracted text
          </button>
        </label>
      )}
      <div className="field-row">
        <label className="field-label">
          Folder
          {groupSelect("folderId", workspace.folders, "No folder")}
        </label>
        <label className="field-label">
          Session
          {groupSelect("sessionId", workspace.sessions, "No session")}
        </label>
      </div>
      <label className="field-label">
        Tags
        <input
          value={tags}
          placeholder="work, research, useful"
          onChange={(e) => {
            setTags(e.target.value);
            patch({ tags: parseTags(e.target.value) });
          }}
        />
        <small>Separate tags with commas.</small>
      </label>
      {clip.type === "text" && (
        <label className="check-label">
          <input
            type="checkbox"
            checked={clip.snippet}
            onChange={(e) => patch({ snippet: e.target.checked })}
          />
          Save as reusable snippet <small>Use {"{{name}}"} for blanks</small>
        </label>
      )}
      {clip.snippet && clip.type === "text" && (
        <label className="field-label">
          Abbreviation
          <input
            value={clip.abbreviation ?? ""}
            placeholder="e.g. sig"
            maxLength={32}
            onChange={(e) => {
              const value = e.target.value.replace(/\s/g, "");
              if (ABBREVIATION.test(value)) patch({ abbreviation: value });
            }}
          />
          <small>
            Type it in any app, then press <kbd>Ctrl Alt E</kbd> to expand. {"{{date}}"},{" "}
            {"{{time}}"} and {"{{clipboard}}"} fill in automatically.
          </small>
        </label>
      )}
      <button
        type="button"
        className="text-button danger"
        onClick={() => actions.removeClips([clip.id])}
      >
        <Trash2 size={14} /> Delete clip
      </button>
    </aside>
  );
}
