import { invoke } from "@tauri-apps/api/core";

let languages = ["eng"];
/** Kept in step with Settings › Text recognition. */
export const setOcrLanguages = (next: string[]) => (languages = next);
export const recognizeText = (base64Data: string) =>
  invoke<string>("extract_text_from_image", { base64Data, languages });

/** A language SnapNote can read: built in, downloaded, or downloadable. */
export interface OcrLanguage {
  code: string;
  size: number;
  url: string;
  installed: boolean;
  removable: boolean;
}
export const ocrCatalog = () => invoke<OcrLanguage[]>("ocr_catalog");
export const removeLanguage = (language: string) =>
  invoke<void>("ocr_remove_language", { language });

/**
 * Fetches a model from the Tesseract project and hands it to the app, which
 * checks its size and SHA-256 before saving it. The only time SnapNote goes
 * online for OCR.
 */
export async function downloadLanguage(
  language: OcrLanguage,
  onProgress: (fraction: number) => void,
) {
  const response = await fetch(language.url);
  if (!response.ok || !response.body) throw new Error(`Download failed (${response.status}).`);
  const data = new Uint8Array(language.size);
  const reader = response.body.getReader();
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (received + value.length > data.length) {
      await reader.cancel();
      throw new Error("The download was larger than expected.");
    }
    data.set(value, received);
    received += value.length;
    onProgress(received / data.length);
  }
  if (received !== data.length) throw new Error("The download was incomplete. Try again.");
  await invoke("ocr_install_language", data, { headers: { language: language.code } });
}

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
  ben: "Bengali",
  fas: "Persian",
  ind: "Indonesian",
  ita: "Italian",
  jpn: "Japanese",
  kor: "Korean",
  nld: "Dutch",
  pan: "Punjabi",
  rus: "Russian",
  tur: "Turkish",
  vie: "Vietnamese",
};
/** "4113088" → "4.1 MB" */
export const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;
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
