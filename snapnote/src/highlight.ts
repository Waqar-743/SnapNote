import { common, createLowlight } from "lowlight";

const CODE_HINT =
  /[{};]\s*$|=>|<\/?[a-z][\w-]*[\s>]|^\s*(def|class|import|from|function|const|let|var|return|if|for|while|#include|public|private|fn|func|package|SELECT|INSERT|UPDATE)\b/im;
const cache = new Map<string, HastRoot | null>();
// Languages people copy most, in tie-break order. CSS is only considered for
// stylesheet-shaped text because its grammar matches almost anything.
const LANGUAGES = [
  "javascript",
  "typescript",
  "python",
  "bash",
  "xml",
  "sql",
  "java",
  "csharp",
  "cpp",
  "go",
  "rust",
  "php",
  "yaml",
];
const grammars = (names: string[]) =>
  Object.fromEntries(names.map((name) => [name, common[name as keyof typeof common]]));
const clips = createLowlight(grammars([...LANGUAGES, "json", "css"]));
/** Grammars for note code blocks, which detect their language as you type. */
export const lowlight = createLowlight(grammars([...LANGUAGES, "json"]));
const CSS_SHAPE = /^\s*[.#@:\w[\]*>+~, -]+\{[^{}]*:[^{}]*\}/m;
const SCRIPT_WORDS = /\b(function|return|const|let|var|def|class|import)\b|=>/;

function detect(text: string): HastRoot | null {
  if (/^\s*[[{]/.test(text)) {
    try {
      JSON.parse(text);
      return clips.highlight("json", text) as HastRoot;
    } catch {
      // Not JSON; fall through to detection.
    }
  }
  const css = CSS_SHAPE.test(text) && !SCRIPT_WORDS.test(text);
  const tree = clips.highlightAuto(text, {
    subset: css ? [...LANGUAGES, "css"] : LANGUAGES,
  }) as HastRoot;
  return (tree.data?.relevance ?? 0) >= (css ? 2 : 3) ? tree : null;
}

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
    result = detect(text);
    if (cache.size > 400) cache.clear();
    cache.set(text, result);
  }
  return result;
}
