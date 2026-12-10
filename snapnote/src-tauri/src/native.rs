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

#[cfg(windows)]
mod imp {
    use windows_sys::Win32::System::StationsAndDesktops::{
        CloseDesktop, OpenDesktopW, SwitchDesktop, DESKTOP_SWITCHDESKTOP,
    };
    use windows_sys::Win32::System::SystemInformation::GetTickCount;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};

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
}

#[cfg(not(windows))]
mod imp {
    pub fn idle_seconds() -> Option<u64> {
        None
    }
}
