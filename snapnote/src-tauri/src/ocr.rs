//! Offline text recognition with Tesseract: the copy bundled with the Windows
//! installer when present, otherwise the one on PATH.

use std::{
    fs,
    io::{Cursor, Write},
    path::PathBuf,
    process::Command,
    sync::atomic::{AtomicU32, Ordering},
};

use image::{DynamicImage, ImageFormat};
use tauri::Manager;

const MISSING: &str = "OCR engine not available. Reinstall SnapNote, or install Tesseract and restart the app (Linux: `sudo apt install tesseract-ocr`, macOS: `brew install tesseract`).";
static NEXT_FILE: AtomicU32 = AtomicU32::new(0);

fn command(app: &tauri::AppHandle) -> Command {
    let exe = if cfg!(windows) {
        "tesseract.exe"
    } else {
        "tesseract"
    };
    let bundled = app
        .path()
        .resource_dir()
        .map(|dir| dir.join("tesseract"))
        .ok()
        .filter(|dir| dir.join(exe).is_file());
    let mut command = Command::new(match &bundled {
        Some(dir) => dir.join(exe),
        None => PathBuf::from(exe),
    });
    if let Some(dir) = bundled {
        command.env("TESSDATA_PREFIX", dir.join("tessdata"));
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

/// Installed recognition languages, such as `eng` or `chi_sim`.
pub fn languages(app: &tauri::AppHandle) -> Result<Vec<String>, String> {
    let output = command(app)
        .arg("--list-langs")
        .output()
        .map_err(|_| MISSING.to_string())?;
    // Tesseract 4 prints the list on stderr, Tesseract 5 on stdout.
    let text = String::from_utf8_lossy(&output.stdout).to_string()
        + &String::from_utf8_lossy(&output.stderr);
    let mut languages: Vec<String> = text
        .lines()
        .map(str::trim)
        .filter(|line| valid_language(line) && !matches!(*line, "osd" | "equ"))
        .map(String::from)
        .collect();
    languages.sort();
    languages.dedup();
    Ok(languages)
}

fn valid_language(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 20
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// Removes the temporary image even if recognition fails.
struct TempImage(PathBuf);
impl Drop for TempImage {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

pub fn recognize(
    app: &tauri::AppHandle,
    image: &DynamicImage,
    languages: &[String],
) -> Result<String, String> {
    if languages.len() > 10 || !languages.iter().all(|l| valid_language(l)) {
        return Err("Choose up to 10 installed OCR languages.".into());
    }
    let languages = if languages.is_empty() {
        "eng".to_string()
    } else {
        languages.join("+")
    };
    let mut png = Vec::new();
    image
        .write_to(&mut Cursor::new(&mut png), ImageFormat::Png)
        .map_err(|e| format!("Unable to prepare image for OCR: {e}"))?;
    let path = std::env::temp_dir().join(format!(
        "snapnote-ocr-{}-{}.png",
        std::process::id(),
        NEXT_FILE.fetch_add(1, Ordering::SeqCst)
    ));
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|e| format!("Unable to prepare image for OCR: {e}"))?;
    let temp = TempImage(path);
    file.write_all(&png).map_err(|e| e.to_string())?;
    drop(file);
    let output = command(app)
        .arg(&temp.0)
        .arg("stdout")
        .args(["-l", &languages])
        .output()
        .map_err(|_| MISSING.to_string())?;
    if !output.status.success() {
        return Err(format!(
            "OCR failed. Check the selected languages in Settings: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}
