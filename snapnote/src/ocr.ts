import { invoke } from "@tauri-apps/api/core";

let languages = ["eng"];
/** Kept in step with Settings › Text recognition. */
export const setOcrLanguages = (next: string[]) => (languages = next);
export const recognizeText = (base64Data: string) =>
  invoke<string>("extract_text_from_image", { base64Data, languages });

const NAMES: Record<string, string> = {
  eng: "English",
  urd: "Urdu",
  ara: "Arabic",
  hin: "Hindi",
  fra: "French",
  deu: "German",
  spa: "Spanish",
  por: "Portuguese",
  chi_sim: "Chinese (Simplified)",
  chi_tra: "Chinese (Traditional)",
};
const display = new Intl.DisplayNames(undefined, { type: "language" });
/** "urd" → "Urdu"; unknown codes stay as they are. */
export function languageName(code: string) {
  if (NAMES[code]) return NAMES[code];
  try {
    const name = display.of(code);
    return name && name !== code ? name : code;
  } catch {
    return code;
  }
}
