/** Convert note HTML (as produced by the TipTap editor) to Markdown. */
export function htmlToMarkdown(html: string, title = "") {
  const page = `<!doctype html><html><body>${html}</body></html>`;
  const body = new DOMParser().parseFromString(page, "text/html").body;
  const blocks = Array.from(body.children).flatMap((el) => block(el));
  return [title && `# ${escape(title)}`, ...blocks].filter(Boolean).join("\n\n") + "\n";
}

const escape = (text: string) => text.replace(/([\\`*_[\]<>#|~=])/g, "\\$1");

function inline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return escape(node.textContent ?? "");
  if (!(node instanceof Element)) return "";
  const inner = Array.from(node.childNodes).map(inline).join("");
  const wrap = (mark: string) => (inner.trim() ? `${mark}${inner}${mark}` : inner);
  switch (node.tagName) {
    case "STRONG":
    case "B":
      return wrap("**");
    case "EM":
    case "I":
      return wrap("_");
    case "S":
    case "DEL":
      return wrap("~~");
    case "MARK":
      return wrap("==");
    case "U":
      return `<u>${inner}</u>`;
    case "CODE":
      return "`" + (node.textContent ?? "").replace(/`/g, "\\`") + "`";
    case "BR":
      return "  \n";
    case "A":
      return `[${inner}](${node.getAttribute("href") ?? ""})`;
    case "IMG":
      return `![image](${node.getAttribute("src") ?? ""})`;
    default:
      return inner;
  }
}

/** Indent every line after the first so it stays inside a list item. */
const hang = (lines: string[], marker: string) =>
  lines.map((line, i) => (i ? " ".repeat(marker.length) + line : marker + line));

function block(el: Element): string[] {
  const tag = el.tagName;
  if (/^H[1-6]$/.test(tag)) return [`${"#".repeat(Number(tag[1]))} ${inline(el)}`];
  if (tag === "HR") return ["---"];
  if (tag === "IMG") return [inline(el)];
  if (tag === "PRE") {
    const code = el.querySelector("code");
    const language = /language-([\w+-]+)/.exec(code?.className ?? "")?.[1] ?? "";
    return ["```" + language + "\n" + (el.textContent ?? "").replace(/\n$/, "") + "\n```"];
  }
  if (tag === "BLOCKQUOTE") {
    const inner = Array.from(el.children).flatMap(block).join("\n\n");
    return [inner.replace(/^/gm, "> ")];
  }
  if (tag === "UL" || tag === "OL") {
    const task = el.getAttribute("data-type") === "taskList";
    return [
      Array.from(el.children)
        .map((li, i) => {
          const marker = task
            ? `- [${li.getAttribute("data-checked") === "true" ? "x" : " "}] `
            : tag === "OL"
              ? `${i + 1}. `
              : "- ";
          // Task items wrap their content in a <div> next to the checkbox label.
          const content = task ? (li.querySelector(":scope > div") ?? li) : li;
          const lines = Array.from(content.children).flatMap(block).join("\n").split("\n");
          return hang(lines, marker).join("\n");
        })
        .join("\n"),
    ];
  }
  if (tag === "P" || tag === "DIV") {
    const text = inline(el).trim();
    return text ? [text] : [];
  }
  return [inline(el)];
}
