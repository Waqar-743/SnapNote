//! Small platform helpers that Tauri does not provide.

/// Seconds since the last keyboard or mouse input anywhere in the session,
/// when the platform reports it. Callers fall back to in-app activity.
pub fn idle_seconds() -> Option<u64> {
    imp::idle_seconds()
}

/// Whether the interactive session is locked.
#[cfg(windows)]
pub fn screen_locked() -> bool {
    imp::screen_locked()
}

/// Key chords SnapNote sends to other apps.
#[derive(Clone, Copy)]
pub enum Keys {
    Paste,
    Copy,
    /// Extend the selection to the start of the previous word.
    SelectWordLeft,
    /// Collapse a selection to its end.
    Right,
}

/// The window that has keyboard focus, to return to after SnapNote hides.
pub fn foreground() -> Option<isize> {
    imp::foreground()
}

/// Give keyboard focus back to a window captured with [`foreground`].
pub fn activate(window: isize) {
    imp::activate(window)
}

/// Wait (briefly) until the user lets go of the shortcut's modifier keys,
/// so synthetic keys are not combined with them. On Windows the hotkey
/// swallows its letter, so the app in front sees a lone Alt press: mask it
/// first, and leave the menu mode it may have opened once the keys are up.
pub fn wait_for_modifiers() {
    imp::wait_for_modifiers()
}

/// Type a key chord into the focused app.
pub fn send(keys: Keys) -> Result<(), String> {
    imp::send(keys)
}

#[cfg(windows)]
mod imp {
    use super::Keys;
    use std::{thread, time::Duration};
    use windows_sys::Win32::System::StationsAndDesktops::{
        CloseDesktop, OpenDesktopW, SwitchDesktop, DESKTOP_SWITCHDESKTOP,
    };
    use windows_sys::Win32::System::SystemInformation::GetTickCount;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT,
        KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, VK_CONTROL, VK_ESCAPE, VK_LEFT, VK_LWIN, VK_MENU,
        VK_RIGHT, VK_RWIN, VK_SHIFT,
    };
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetGUIThreadInfo, GetWindowThreadProcessId, SetForegroundWindow,
        GUITHREADINFO, GUI_INMENUMODE, GUI_SYSTEMMENUMODE,
    };

    /// An unassigned virtual key: pressing it between Alt down and Alt up
    /// stops Windows from treating the Alt release as "open the menu".
    const VK_MASK: u16 = 0xE8;

    pub fn idle_seconds() -> Option<u64> {
        let mut info = LASTINPUTINFO {
            cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        // SAFETY: `info` is a correctly sized, writable LASTINPUTINFO.
        if unsafe { GetLastInputInfo(&mut info) } == 0 {
            return None;
        }
        Some(u64::from(unsafe { GetTickCount() }.wrapping_sub(info.dwTime)) / 1000)
    }

    /// The default desktop cannot become the input desktop while the
    /// workstation is locked, so switching to it fails.
    pub fn screen_locked() -> bool {
        let name: Vec<u16> = "Default\0".encode_utf16().collect();
        // SAFETY: `name` is NUL-terminated; the handle is closed below.
        unsafe {
            let desktop = OpenDesktopW(name.as_ptr(), 0, 0, DESKTOP_SWITCHDESKTOP);
            if desktop.is_null() {
                return false;
            }
            let locked = SwitchDesktop(desktop) == 0;
            CloseDesktop(desktop);
            locked
        }
    }

    pub fn foreground() -> Option<isize> {
        // SAFETY: plain query without arguments.
        let window = unsafe { GetForegroundWindow() };
        (!window.is_null()).then_some(window as isize)
    }

    pub fn activate(window: isize) {
        // SAFETY: a stale handle only makes the call fail.
        unsafe { SetForegroundWindow(window as _) };
    }

    fn in_menu_mode() -> bool {
        // SAFETY: plain queries; `info` is a correctly sized GUITHREADINFO.
        unsafe {
            let window = GetForegroundWindow();
            if window.is_null() {
                return false;
            }
            let thread = GetWindowThreadProcessId(window, std::ptr::null_mut());
            let mut info: GUITHREADINFO = std::mem::zeroed();
            info.cbSize = std::mem::size_of::<GUITHREADINFO>() as u32;
            GetGUIThreadInfo(thread, &mut info) != 0
                && info.flags & (GUI_INMENUMODE | GUI_SYSTEMMENUMODE) != 0
        }
    }

    pub fn wait_for_modifiers() {
        let _ = input(&[key(VK_MASK, false), key(VK_MASK, true)]);
        release_modifiers();
        // The app handles the Alt release on its own thread; give it a moment.
        thread::sleep(Duration::from_millis(80));
        if in_menu_mode() {
            let _ = input(&[key(VK_ESCAPE, false), key(VK_ESCAPE, true)]);
            thread::sleep(Duration::from_millis(50));
        }
    }

    fn release_modifiers() {
        for _ in 0..100 {
            let held = [VK_CONTROL, VK_MENU, VK_SHIFT, VK_LWIN, VK_RWIN]
                .iter()
                // SAFETY: plain key-state query.
                .any(|key| unsafe { GetAsyncKeyState(i32::from(*key)) } as u16 & 0x8000 != 0);
            if !held {
                return;
            }
            thread::sleep(Duration::from_millis(20));
        }
    }

    fn key(vk: u16, up: bool) -> INPUT {
        // Arrow keys are extended keys; without the flag they act as numpad keys.
        let extended = if vk == VK_LEFT || vk == VK_RIGHT {
            KEYEVENTF_EXTENDEDKEY
        } else {
            0
        };
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: extended | if up { KEYEVENTF_KEYUP } else { 0 },
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        }
    }

    pub fn send(keys: Keys) -> Result<(), String> {
        let (modifiers, main): (&[u16], u16) = match keys {
            Keys::Paste => (&[VK_CONTROL], b'V'.into()),
            Keys::Copy => (&[VK_CONTROL], b'C'.into()),
            Keys::SelectWordLeft => (&[VK_CONTROL, VK_SHIFT], VK_LEFT),
            Keys::Right => (&[], VK_RIGHT),
        };
        let mut inputs: Vec<INPUT> = modifiers.iter().map(|m| key(*m, false)).collect();
        inputs.push(key(main, false));
        inputs.push(key(main, true));
        inputs.extend(modifiers.iter().rev().map(|m| key(*m, true)));
        input(&inputs)
    }

    fn input(inputs: &[INPUT]) -> Result<(), String> {
        // SAFETY: `inputs` is a valid slice of keyboard INPUT records.
        let sent = unsafe {
            SendInput(
                inputs.len() as u32,
                inputs.as_ptr(),
                std::mem::size_of::<INPUT>() as i32,
            )
        };
        if sent as usize == inputs.len() {
            Ok(())
        } else {
            Err("Windows blocked the simulated keystroke.".into())
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use super::Keys;
    use std::process::Command;

    pub fn idle_seconds() -> Option<u64> {
        None
    }

    /// X11 via xdotool on Linux; System Events on macOS.
    fn run(program: &str, args: &[&str]) -> Result<String, String> {
        let output = Command::new(program)
            .args(args)
            .output()
            .map_err(|_| format!("Pasting into other apps needs `{program}` installed."))?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    }

    pub fn foreground() -> Option<isize> {
        if cfg!(target_os = "macos") {
            return None;
        }
        run("xdotool", &["getwindowfocus"]).ok()?.parse().ok()
    }

    pub fn activate(window: isize) {
        let id = window.to_string();
        if run("xdotool", &["windowactivate", "--sync", &id]).is_err() {
            let _ = run("xdotool", &["windowfocus", "--sync", &id]);
        }
    }

    pub fn wait_for_modifiers() {}

    pub fn send(keys: Keys) -> Result<(), String> {
        if cfg!(target_os = "macos") {
            let script = match keys {
                Keys::Paste => "keystroke \"v\" using command down",
                Keys::Copy => "keystroke \"c\" using command down",
                Keys::SelectWordLeft => "key code 123 using {option down, shift down}",
                Keys::Right => "key code 124",
            };
            let script = format!("tell application \"System Events\" to {script}");
            return run("osascript", &["-e", &script]).map(|_| ());
        }
        let chord = match keys {
            Keys::Paste => "ctrl+v",
            Keys::Copy => "ctrl+c",
            Keys::SelectWordLeft => "ctrl+shift+Left",
            Keys::Right => "Right",
        };
        run("xdotool", &["key", "--clearmodifiers", chord]).map(|_| ())
    }
}
