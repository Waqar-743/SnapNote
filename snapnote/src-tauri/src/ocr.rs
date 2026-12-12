//! Offline text recognition with Tesseract: the copy bundled with the Windows
//! installer when present, otherwise the one on PATH.
//!
//! The installer ships English only. Other languages are downloaded on request
//! into the user's own `tessdata` folder, which also holds a copy of the
//! built-in models so Tesseract sees every language in one place.

use std::{
    fs,
    io::{Cursor, Write},
    path::{Path, PathBuf},
    process::Command,
    sync::{
        atomic::{AtomicU32, Ordering},
        Mutex,
    },
};

use image::{DynamicImage, ImageFormat};
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::Manager;

/// Where language models are downloaded from.
const SOURCE: &str = "https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/4.1.0/";

/// Languages SnapNote offers: the compact "fast" models of tessdata_fast
/// 4.1.0, pinned by exact size and SHA-256 so only these files install.
const CATALOG: &[(&str, u64, &str)] = &[
    (
        "ara",
        1432056,
        "e3206d3dc87fd50c24a0fb9f01838615911d25168f4e64415244b67d2bb3e729",
    ),
    (
        "ben",
        855841,
        "31163084c279aaebd376216f0c3d5c17ad4b5fee8db49dae79c20000b5de5964",
    ),
    (
        "chi_sim",
        2469156,
        "a5fcb6f0db1e1d6d8522f39db4e848f05984669172e584e8d76b6b3141e1f730",
    ),
    (
        "chi_tra",
        2366642,
        "529c5b5797d64b126065cd55f2bb4c7fd7b15790798091b1ff259941a829330b",
    ),
    (
        "deu",
        1525436,
        "19d219bbb6672c869d20a9636c6816a81eb9a71796cb93ebe0cb1530e2cdb22d",
    ),
    (
        "eng",
        4113088,
        "7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2",
    ),
    (
        "fas",
        431500,
        "db1c0a91208aff00d3cf1ed2c1d23f76419afd5f024688b4f71adc3f2ce4a505",
    ),
    (
        "fra",
        1130365,
        "ced037562e8c80c13122dece28dd477d399af80911a28791a66a63ac1e3445ca",
    ),
    (
        "hin",
        1122751,
        "4c73ffc59d497c186b19d1e90f5d721d678ea6b2e277b719bee4e2af12271825",
    ),
    (
        "ind",
        1122661,
        "69786901da87ab8766c1ea7fbb10b28f2110c14da3f6c8f2735df131fba95d88",
    ),
    (
        "ita",
        2701314,
        "b8f89e1e785118dac4d51ae042c029a64edb5c3ee42ef73027a6d412748d8827",
    ),
    (
        "jpn",
        2471260,
        "1f5de9236d2e85f5fdf4b3c500f2d4926f8d9449f28f5394472d9e8d83b91b4d",
    ),
    (
        "kor",
        1677415,
        "6b85e11d9bbf07863b97b3523b1b112844c43e713df8b66418a081fd1060b3b2",
    ),
    (
        "nld",
        6050296,
        "ced0e5e046a84c908a6aa7accbef9a232c4a5d9a8276691b81c6ee64d02963f6",
    ),
    (
        "pan",
        497721,
        "1ec0907fc3534065ea9ae190c6bb7ec9e5c74fd9d2fa996aaec7407f11ad8131",
    ),
    (
        "por",
        1982756,
        "c4932b937207a9514b7514d518b931a99938c02a28a5a5a553f8599ed58b7deb",
    ),
    (
        "rus",
        3861738,
        "e16e5e036cce1d9ec2b00063cf8b54472625b9e14d893a169e2b0dedeb4df225",
    ),
    (
        "spa",
        2294433,
        "6f2e04d02774a18f01bed44b1111f2cd7f3ba7ac9dc4373cd3f898a40ea6b464",
    ),
    (
        "tur",
        4550554,
        "7393381111e1152420fc4092cb44eef4237580d21b92bf30d7d221aad192c6b7",
    ),
    (
        "urd",
        1398718,
        "62e8250ce2a994106e313a82e26a516a39e2cf159d0ce3c5b5008387fd0d555f",
    ),
    (
        "vie",
        531275,
        "79df64caf7bcfb2a27df5042ecb6121e196eada34da774956995747636d5bfa1",
    ),
];

const MISSING: &str = "OCR engine not available. Reinstall SnapNote, or install Tesseract and restart the app (Linux: `sudo apt install tesseract-ocr`, macOS: `brew install tesseract`).";
static NEXT_FILE: AtomicU32 = AtomicU32::new(0);

const EXE: &str = if cfg!(windows) {
    "tesseract.exe"
} else {
    "tesseract"
};

/// The engine folder shipped with the installer, if any.
fn bundled(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path()
        .resource_dir()
        .map(|dir| dir.join("tesseract"))
        .ok()
        .filter(|dir| dir.join(EXE).is_file())
}

fn engine(app: &tauri::AppHandle) -> Command {
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut command = Command::new(match bundled(app) {
        Some(dir) => dir.join(EXE),
        None => PathBuf::from(EXE),
    });
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

/// Models that come with the engine: the installer's, or the system's
/// (named in the first line of `tesseract --list-langs`).
fn builtin_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    if let Some(dir) = bundled(app) {
        return Some(dir.join("tessdata"));
    }
    let output = engine(app).arg("--list-langs").output().ok()?;
    let text = String::from_utf8_lossy(&output.stdout).to_string()
        + &String::from_utf8_lossy(&output.stderr);
    let quoted = text.lines().next()?.split('"').nth(1)?;
    Some(PathBuf::from(quoted)).filter(|dir| dir.is_dir())
}

fn models(dir: &Path) -> Vec<String> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    entries
        .filter_map(|entry| {
            let name = entry.ok()?.file_name().into_string().ok()?;
            let code = name.strip_suffix(".traineddata")?;
            valid_language(code).then(|| code.to_string())
        })
        .collect()
}

/// The user's language folder, filled once per run with any built-in
/// models it does not have yet. `None` when it cannot be created.
fn user_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    static READY: Mutex<Option<PathBuf>> = Mutex::new(None);
    let mut ready = READY.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(dir) = ready.as_ref() {
        return Some(dir.clone());
    }
    let dir = app.path().app_local_data_dir().ok()?.join("tessdata");
    fs::create_dir_all(&dir).ok()?;
    if let Some(builtin) = builtin_dir(app) {
        for code in models(&builtin) {
            let file = format!("{code}.traineddata");
            if !dir.join(&file).exists() {
                fs::copy(builtin.join(&file), dir.join(&file)).ok()?;
            }
        }
    }
    *ready = Some(dir.clone());
    Some(dir)
}

fn command(app: &tauri::AppHandle) -> Command {
    let mut command = engine(app);
    if let Some(dir) = user_dir(app).or_else(|| bundled(app).map(|d| d.join("tessdata"))) {
        command.env("TESSDATA_PREFIX", dir);
    }
    command
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Language {
    code: String,
    size: u64,
    url: String,
    installed: bool,
    /// Downloaded by the user rather than shipped with the engine.
    removable: bool,
}

/// Every language SnapNote offers, and which ones are on this device.
pub fn catalog(app: &tauri::AppHandle) -> Result<Vec<Language>, String> {
    let installed = languages(app)?;
    let builtin = builtin_dir(app).map(|dir| models(&dir)).unwrap_or_default();
    let mut list: Vec<Language> = CATALOG
        .iter()
        .map(|(code, size, _)| Language {
            code: code.to_string(),
            size: *size,
            url: format!("{SOURCE}{code}.traineddata"),
            installed: installed.iter().any(|l| l == code),
            removable: !builtin.iter().any(|l| l == code),
        })
        .collect();
    // Languages installed some other way still show up, but cannot be removed.
    for code in installed {
        if !list.iter().any(|l| l.code == code) {
            list.push(Language {
                code,
                size: 0,
                url: String::new(),
                installed: true,
                removable: false,
            });
        }
    }
    Ok(list)
}

/// Save a downloaded model after checking it is exactly the expected file.
pub fn install(app: &tauri::AppHandle, code: &str, data: &[u8]) -> Result<(), String> {
    let (_, size, hash) = CATALOG
        .iter()
        .find(|(c, _, _)| *c == code)
        .ok_or("SnapNote does not offer that language.")?;
    let digest: String = Sha256::digest(data)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    if data.len() as u64 != *size || digest != *hash {
        return Err("The downloaded language file was incomplete or changed. Try again.".into());
    }
    let dir = user_dir(app).ok_or("SnapNote cannot write its language folder.")?;
    let partial = dir.join(format!("{code}.traineddata.part"));
    fs::write(&partial, data).map_err(|e| format!("Unable to save the language: {e}"))?;
    fs::rename(&partial, dir.join(format!("{code}.traineddata")))
        .map_err(|e| format!("Unable to save the language: {e}"))
}

/// Delete a language the user downloaded. Built-in languages stay.
pub fn remove(app: &tauri::AppHandle, code: &str) -> Result<(), String> {
    if !valid_language(code) {
        return Err("Unknown language.".into());
    }
    let builtin = builtin_dir(app).map(|dir| models(&dir)).unwrap_or_default();
    if builtin.iter().any(|l| l == code) {
        return Err("Built-in languages cannot be removed.".into());
    }
    let dir = user_dir(app).ok_or("SnapNote cannot open its language folder.")?;
    fs::remove_file(dir.join(format!("{code}.traineddata")))
        .map_err(|e| format!("Unable to remove the language: {e}"))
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
