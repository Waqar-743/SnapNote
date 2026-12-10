import test from "node:test";
import assert from "node:assert/strict";
import { DOMParser, parseHTML } from "linkedom";

// The converter runs in the WebView; give Node the same DOM APIs.
const { Node, Element } = parseHTML("<html></html>");
Object.assign(globalThis, { DOMParser, Node, Element });
const { htmlToMarkdown } = await import("../src/markdown.ts");

test("note HTML becomes readable Markdown with lists, tasks, code, and images", () => {
  const html = [
    "<h2>Plan</h2>",
    "<p>Use <strong>bold</strong>, <em>italic</em>, <s>old</s>, <mark>key</mark> and <code>npm i</code>.</p>",
    "<ul><li><p>One</p><ul><li><p>Nested</p></li></ul></li><li><p>Two</p></li></ul>",
    "<ol><li><p>First</p></li></ol>",
    '<ul data-type="taskList"><li data-checked="true"><label><input type="checkbox" checked></label><div><p>Done</p></div></li>',
    '<li data-checked="false"><label><input type="checkbox"></label><div><p>Todo</p></div></li></ul>',
    "<blockquote><p>Quoted</p></blockquote>",
    '<pre><code class="language-js">const a = 1 * 2;\n</code></pre>',
    '<hr><img src="data:image/png;base64,AAAA">',
  ].join("");
  assert.equal(
    htmlToMarkdown(html, "My note"),
    [
      "# My note",
      "## Plan",
      "Use **bold**, _italic_, ~~old~~, ==key== and `npm i`\\.".replace("\\.", "."),
      "- One\n  - Nested\n- Two",
      "1. First",
      "- [x] Done\n- [ ] Todo",
      "> Quoted",
      "```js\nconst a = 1 * 2;\n```",
      "---",
      "![image](data:image/png;base64,AAAA)",
    ].join("\n\n") + "\n",
  );
  assert.equal(htmlToMarkdown("<p>2 * 3 = 6 #1</p>"), "2 \\* 3 \\= 6 \\#1\n");
});
