import { common, createLowlight } from "lowlight";

/** highlight.js grammars for ~35 common languages, shared by notes and clips. */
export const lowlight = createLowlight(common);

const CODE_HINT =
  /[{};]\s*$|=>|<\/?[a-z][\w-]*[\s>]|^\s*(def|class|import|from|function|const|let|var|return|if|for|while|#include|public|private|fn|func|package|SELECT|INSERT|UPDATE)\b/im;
const cache = new Map<string, HastRoot | null>();

export type HastNode = {
  type: string;
  value?: string;
  tagName?: string;
  properties?: { className?: string[] };
  children?: HastNode[];
};
type HastRoot = HastNode & { data?: { language?: string; relevance?: number } };

/** Highlighted syntax tree for text that is clearly code, otherwise null. */
export function highlightCode(text: string): HastRoot | null {
  if (text.length > 20_000 || !CODE_HINT.test(text)) return null;
  let result = cache.get(text);
  if (result === undefined) {
    const tree = lowlight.highlightAuto(text) as HastRoot;
    result = (tree.data?.relevance ?? 0) >= 5 ? tree : null;
    if (cache.size > 400) cache.clear();
    cache.set(text, result);
  }
  return result;
}
