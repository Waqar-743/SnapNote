import { useEffect, useRef, useState, type RefObject } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  EditorContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  type ChainedCommands,
  type Editor,
  type NodeViewProps,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { closeHistory } from "@tiptap/pm/history";
import { Placeholder } from "@tiptap/extensions";
import Highlight from "@tiptap/extension-highlight";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import { lowlight } from "../highlight";
import { TaskList, TaskItem } from "@tiptap/extension-list";
import {
  Bold,
  Code,
  CodeXml,
  Copy,
  FileDown,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  Italic,
  List,
  ListOrdered,
  ListTodo,
  Minus,
  Pencil,
  Plus,
  Printer,
  Quote,
  Redo2,
  ScanSearch,
  Search,
  Strikethrough,
  Trash2,
  Underline,
  Undo2,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  forget,
  id,
  plainText,
  type ClipboardPayload,
  type Note,
  type Workspace,
} from "../workspace";
import type { AlertOptions, ConfirmOptions } from "./AppDialog";
import { recognizeText } from "../ocr";
import { errorText, IconButton } from "./ui";

export type Capture = { nonce: string; payload: ClipboardPayload };
const readAsDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Failed to read image data."));
    reader.readAsDataURL(blob);
  });
// Parsing note HTML is costly; unchanged notes keep their object identity.
const textCache = new WeakMap<Note, string>();
const noteText = (note: Note) => {
  let text = textCache.get(note);
  if (text === undefined) textCache.set(note, (text = plainText(note.content)));
  return text;
};

function OCRImageNode({ node, editor, getPos, deleteNode }: NodeViewProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const src = String(node.attrs.src ?? "");
  const extract = async () => {
    if (!src || busy) return;
    setBusy(true);
    setError("");
    try {
      const base64Data = src.startsWith("data:image")
        ? src
        : await readAsDataUrl(await (await fetch(src)).blob());
      const text = await recognizeText(base64Data);
      const position = typeof getPos === "function" ? getPos() : null;
      if (typeof position === "number")
        editor
          .chain()
          .focus()
          .insertContentAt(position + node.nodeSize, {
            type: "paragraph",
            content: [{ type: "text", text: text || "(No text detected)" }],
          })
          .run();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <NodeViewWrapper className="image-node-block">
      <img src={src} alt="Pasted" className="note-image" />
      <div className="note-image-actions" contentEditable={false}>
        <button type="button" className="ocr-button" disabled={busy} onClick={extract}>
          <ScanSearch size={14} /> {busy ? "Extracting..." : "Extract Text"}
        </button>
        <button
          type="button"
          aria-label="Delete image from note"
          title="Delete image from note (undo with Ctrl+Z)"
          onClick={() => {
            // A separate history step lets one undo restore the image even
            // right after a paste or OCR insertion.
            editor.view.dispatch(closeHistory(editor.state.tr));
            deleteNode();
          }}
        >
          <Trash2 size={14} /> Delete image
        </button>
      </div>
      {error && (
        <p role="alert" className="inline-error">
          {error}
        </p>
      )}
    </NodeViewWrapper>
  );
}

const extensions = () => [
  StarterKit.configure({ codeBlock: false, link: { openOnClick: false, autolink: false } }),
  // Code blocks detect their language and highlight as you type.
  CodeBlockLowlight.configure({ lowlight, defaultLanguage: null }),
  Image.extend({
    addNodeView: () => ReactNodeViewRenderer(OCRImageNode),
  }).configure({
    allowBase64: true,
  }),
  Highlight.configure({ multicolor: false }),
  Placeholder.configure({ placeholder: "Start typing your note…" }),
  TaskList,
  TaskItem.configure({ nested: true }),
];

type Tool = [string, LucideIcon, (c: ChainedCommands) => ChainedCommands, string?, object?];
const TOOL_GROUPS: Tool[][] = [
  [
    ["Bold", Bold, (c) => c.toggleBold(), "bold"],
    ["Italic", Italic, (c) => c.toggleItalic(), "italic"],
    ["Underline", Underline, (c) => c.toggleUnderline(), "underline"],
    ["Strikethrough", Strikethrough, (c) => c.toggleStrike(), "strike"],
    ["Highlight", Highlighter, (c) => c.toggleHighlight(), "highlight"],
  ],
  ([1, 2, 3] as const).map((level, i) => [
    `Heading ${level}`,
    [Heading1, Heading2, Heading3][i],
    (c) => c.toggleHeading({ level }),
    "heading",
    { level },
  ]),
  [
    ["Bullet list", List, (c) => c.toggleBulletList(), "bulletList"],
    ["Ordered list", ListOrdered, (c) => c.toggleOrderedList(), "orderedList"],
    ["Task list", ListTodo, (c) => c.toggleTaskList(), "taskList"],
  ],
  [
    ["Blockquote", Quote, (c) => c.toggleBlockquote(), "blockquote"],
    ["Inline code", Code, (c) => c.toggleCode(), "code"],
    ["Code block", CodeXml, (c) => c.toggleCodeBlock(), "codeBlock"],
    ["Horizontal rule", Minus, (c) => c.setHorizontalRule()],
  ],
  [
    ["Undo", Undo2, (c) => c.undo()],
    ["Redo", Redo2, (c) => c.redo()],
  ],
];

export function insertPayload(editor: Editor, payload: ClipboardPayload) {
  if (payload.type === "image")
    return editor.chain().focus("end").setImage({ src: payload.data }).run();
  // Insert literal text nodes (never HTML), keeping line breaks.
  const content = payload.data
    .split("\n")
    .flatMap((line, i) => [
      ...(i ? [{ type: "hardBreak" }] : []),
      ...(line ? [{ type: "text", text: line }] : []),
    ]);
  return editor.chain().focus("end").insertContent({ type: "paragraph", content }).run();
}

type EditorProps = {
  note: Note;
  onChange: (html: string) => void;
  capture: Capture | null;
  onCaptureConsumed: () => void;
  onClip: (payload: ClipboardPayload) => void;
  onAlert: (options: AlertOptions) => Promise<void>;
  onExport: (note: Note, format: "markdown" | "pdf") => void;
};

function NoteEditor({
  note,
  onChange,
  capture,
  onCaptureConsumed,
  onClip,
  onAlert,
  onExport,
}: EditorProps) {
  const consumed = useRef<string | null>(null);
  const editor = useEditor({
    extensions: extensions(),
    content: note.content,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: { class: "tiptap-editor note-content" },
      handlePaste: (_view, event, slice) => {
        const file = Array.from(event.clipboardData?.items ?? [])
          .find((item) => item.type.startsWith("image/"))
          ?.getAsFile();
        const html = event.clipboardData?.getData("text/html") ?? "";
        const pasted = html ? new DOMParser().parseFromString(html, "text/html") : null;
        const imageOnlyHtml = Boolean(
          pasted?.querySelector("img") && !pasted.body.textContent?.trim(),
        );
        // WebKit can expose a bitmap only in ProseMirror's parsed slice,
        // with a temporary blob URL and no HTML/File in clipboardData.
        let parsedImage = false;
        slice.content.descendants((n) => {
          if (n.type.name === "image") parsedImage = true;
        });
        const imageOnlySlice =
          parsedImage && !slice.content.textBetween(0, slice.content.size).trim();
        if (!file && !((imageOnlyHtml || imageOnlySlice) && isTauri())) return false;
        event.preventDefault();
        if (file && file.size > 8_000_000) {
          void onAlert({
            title: "Image is too large",
            description: "Choose an image smaller than 8 MB.",
            icon: "warning",
          });
          return true;
        }
        // Resolve WebKit's transient clipboard bitmap natively so the note
        // stores self-contained image data.
        const data = file
          ? readAsDataUrl(file)
          : invoke<ClipboardPayload>("read_clipboard").then((p) => {
              if (p.type !== "image")
                throw new Error("Copy the image again before pasting it into the note.");
              return p.data;
            });
        data
          .then((src) => {
            if (editor && !editor.isDestroyed) editor.chain().focus().setImage({ src }).run();
          })
          .catch((e) =>
            onAlert({
              title: "Could not paste image",
              description: errorText(e),
              icon: "warning",
            }),
          );
        return true;
      },
    },
    onUpdate: ({ editor }) => onChange(editor.getHTML()),
  });

  useEffect(() => {
    if (!editor || !capture) return;
    let active = true;
    const deliver = () => {
      if (!active || !editor.isInitialized || editor.isDestroyed) return;
      if (consumed.current === capture.nonce) return;
      if (insertPayload(editor, capture.payload)) {
        consumed.current = capture.nonce;
        onCaptureConsumed();
      }
    };
    // TipTap sets isInitialized immediately after its create event.
    const created = () => queueMicrotask(deliver);
    editor.on("create", created);
    queueMicrotask(deliver);
    return () => {
      active = false;
      editor.off("create", created);
    };
  }, [editor, capture, onCaptureConsumed]);

  if (!editor) return null;
  return (
    <div className="note-editor">
      <div className="note-toolbar" role="toolbar" aria-label="Note formatting">
        {TOOL_GROUPS.map((group, i) => (
          <div className="tool-group" key={i}>
            {group.map(([label, icon, command, name, attrs]) => {
              const active = Boolean(name && editor.isActive(name, attrs));
              return (
                <IconButton
                  key={label}
                  label={label}
                  icon={icon}
                  className={active ? "active" : ""}
                  aria-pressed={active}
                  onClick={() => command(editor.chain().focus()).run()}
                />
              );
            })}
          </div>
        ))}
        <button
          type="button"
          className="text-button"
          disabled={!editor.getText().length}
          onClick={() =>
            onClip({
              type: "text",
              data: editor.getText({ blockSeparator: "\n" }),
            })
          }
        >
          <Copy size={14} /> Save as clip
        </button>
        <IconButton
          label="Export as Markdown"
          icon={FileDown}
          onClick={() => onExport(note, "markdown")}
        />
        <IconButton
          label="Print or save as PDF"
          icon={Printer}
          onClick={() => onExport(note, "pdf")}
        />
      </div>
      <div className="note-paper">
        <h1 className="print-title">{note.title}</h1>
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}

type Props = Omit<EditorProps, "note" | "onChange"> & {
  workspace: Workspace;
  mutate: (fn: (w: Workspace) => Workspace) => void;
  onSelect: (id: string) => void;
  onConfirm: (options: ConfirmOptions) => Promise<boolean>;
  searchRef: RefObject<HTMLInputElement | null>;
};

export default function NotesWorkspace({
  workspace,
  mutate,
  onSelect,
  onConfirm,
  searchRef,
  ...editor
}: Props) {
  const { notes, activeNoteId } = workspace;
  const active = notes.find((n) => n.id === activeNoteId) ?? notes[0];
  const [renaming, setRenaming] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const q = query.toLocaleLowerCase();
  const shown = notes.filter((n) => `${n.title} ${noteText(n)}`.toLocaleLowerCase().includes(q));
  const patch = (noteId: string, change: Partial<Note>) =>
    mutate((w) => ({
      ...w,
      notes: w.notes.map((n) => (n.id === noteId ? { ...n, ...change, updatedAt: Date.now() } : n)),
    }));
  const add = () => {
    const note = { id: id(), title: "Untitled", content: "", updatedAt: Date.now() };
    mutate((w) => ({ ...w, notes: [...w.notes, note] }));
    onSelect(note.id);
  };
  const remove = async (note: Note) => {
    if (notes.length === 1) return;
    const confirmed =
      !note.content ||
      (await onConfirm({
        title: `Delete “${note.title}”?`,
        description:
          "This note and its content will be permanently removed. Export a backup first if you want to keep a copy.",
        confirmLabel: "Delete note",
        tone: "danger",
        icon: "delete",
      }));
    if (!confirmed) return;
    mutate((w) => {
      const rest = w.notes.filter((n) => n.id !== note.id);
      if (!rest.length) return w;
      const stillActive = rest.some((n) => n.id === w.activeNoteId);
      return {
        ...w,
        notes: rest,
        removed: forget(w.removed, [note.id]),
        activeNoteId: stillActive ? w.activeNoteId : rest[0].id,
      };
    });
  };

  return (
    <section className="notes-workspace">
      <aside className="notes-index">
        <label className="search-field compact">
          <Search size={15} />
          <input
            ref={searchRef}
            aria-label="Search notes"
            placeholder="Find a note…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <small>{shown.length}</small>
        </label>
        <div className="note-tabs" role="tablist" aria-label="Notes">
          {shown.map((note) => (
            <div className={`note-tab ${note.id === active.id ? "active" : ""}`} key={note.id}>
              {renaming === note.id ? (
                <input
                  autoFocus
                  aria-label="Note name"
                  defaultValue={note.title}
                  onBlur={(e) => {
                    patch(note.id, {
                      title: e.target.value.trim() || "Untitled",
                    });
                    setRenaming(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") setRenaming(null);
                  }}
                />
              ) : (
                <button
                  type="button"
                  role="tab"
                  aria-selected={note.id === active.id}
                  onClick={() => onSelect(note.id)}
                  onDoubleClick={() => setRenaming(note.id)}
                >
                  <strong>{note.title}</strong>
                  <small>{noteText(note).slice(0, 90) || "Empty note"}</small>
                </button>
              )}
              <span className="note-tab-actions">
                <IconButton
                  className="small"
                  label={`Rename ${note.title}`}
                  title="Rename note"
                  icon={Pencil}
                  size={13}
                  onClick={() => setRenaming(note.id)}
                />
                {notes.length > 1 && (
                  <IconButton
                    className="small"
                    label={`Close ${note.title}`}
                    title="Delete note"
                    icon={X}
                    size={13}
                    onClick={() => void remove(note)}
                  />
                )}
              </span>
            </div>
          ))}
        </div>
        <button type="button" className="button new-note" aria-label="New note" onClick={add}>
          <Plus size={15} /> New note
        </button>
      </aside>
      <NoteEditor
        key={active.id}
        note={active}
        onChange={(content) => patch(active.id, { content })}
        {...editor}
      />
    </section>
  );
}
