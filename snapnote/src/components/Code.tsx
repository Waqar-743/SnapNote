import { createElement, type ReactNode } from "react";
import { highlightCode, type HastNode } from "../highlight";

const render = (node: HastNode, key: number): ReactNode => {
  if (node.type === "text") return node.value;
  const children = node.children?.map(render);
  if (node.type !== "element") return children;
  return createElement(
    node.tagName ?? "span",
    { key, className: node.properties?.className?.join(" ") },
    children,
  );
};

/** A text preview, syntax highlighted when it looks like code. Lazy-loaded. */
export default function Code({ text }: { text: string }) {
  const tree = highlightCode(text);
  return (
    <pre className={tree ? "hljs" : undefined} data-language={tree?.data?.language}>
      {tree ? render(tree, 0) : text}
    </pre>
  );
}
