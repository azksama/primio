use std::ptr::{null, null_mut};
use windows_sys::Win32::{
    Graphics::Gdi::{
        ChangeDisplaySettingsExW, EnumDisplaySettingsW, CDS_TEST, DEVMODEW, DM_DISPLAYFREQUENCY,
        ENUM_CURRENT_SETTINGS,
    },
    UI::Controls::Dialogs::{
        GetOpenFileNameW, OFN_FILEMUSTEXIST, OFN_NOCHANGEDIR, OFN_PATHMUSTEXIST, OPENFILENAMEW,
    },
};

/// Only change frequency, never resolution, depth or persistent system settings.
pub struct FrameRate {
    name: Vec<u16>,
    original: u32,
    applied: u32,
}
fn mode(name: &[u16], index: u32) -> Option<DEVMODEW> {
    let mut m = DEVMODEW {
        dmSize: std::mem::size_of::<DEVMODEW>() as u16,
        ..Default::default()
    };
    // SAFETY: name is NUL terminated, m lives throughout the call.
    (unsafe { EnumDisplaySettingsW(name.as_ptr(), index, &mut m) } != 0).then_some(m)
}
fn set(name: &[u16], hz: u32, flags: u32) -> bool {
    let m = DEVMODEW {
        dmSize: std::mem::size_of::<DEVMODEW>() as u16,
        dmFields: DM_DISPLAYFREQUENCY,
        dmDisplayFrequency: hz,
        ..Default::default()
    };
    // SAFETY: no private driver data or pointers are passed.
    unsafe { ChangeDisplaySettingsExW(name.as_ptr(), &m, null_mut(), flags, null()) == 0 }
}
fn fits(hz: u32, fps: f64) -> bool {
    let ratio = hz as f64 / fps;
    ratio >= 0.99 && (ratio - ratio.round()).abs() < 0.005
}
impl FrameRate {
    pub fn adapt(display: &str, fps: f64) -> Option<Self> {
        if display.is_empty() || !(10.0..=120.0).contains(&fps) {
            return None;
        }
        let name = display.encode_utf16().chain(Some(0)).collect::<Vec<_>>();
        let current = mode(&name, ENUM_CURRENT_SETTINGS)?;
        let original = current.dmDisplayFrequency;
        if original < 20 || fits(original, fps) {
            return None;
        }
        let applied = (0..1024)
            .map_while(|i| mode(&name, i))
            .filter(|m| {
                m.dmPelsWidth == current.dmPelsWidth
                    && m.dmPelsHeight == current.dmPelsHeight
                    && m.dmBitsPerPel == current.dmBitsPerPel
                    // SAFETY: EnumDisplaySettings fills the display (not printer) variant.
                    && unsafe { m.Anonymous2.dmDisplayFlags == current.Anonymous2.dmDisplayFlags }
            })
            .map(|m| m.dmDisplayFrequency)
            .filter(|hz| *hz >= 23 && fits(*hz, fps))
            .min_by_key(|hz| hz.abs_diff(original))?;
        (set(&name, applied, CDS_TEST) && set(&name, applied, 0)).then(|| Self {
            name,
            original,
            applied,
        })
    }
}
impl Drop for FrameRate {
    fn drop(&mut self) {
        if mode(&self.name, ENUM_CURRENT_SETTINGS)
            .is_some_and(|m| m.dmDisplayFrequency == self.applied)
        {
            set(&self.name, self.original, 0);
        }
    }
}

pub fn pick_subtitle() -> Option<String> {
    let filter: Vec<u16> = "Sous-titres SRT et ASS\0*.srt;*.ass\0\0"
        .encode_utf16()
        .collect();
    let mut path = vec![0u16; 32768];
    let mut dialog = OPENFILENAMEW {
        lStructSize: std::mem::size_of::<OPENFILENAMEW>() as u32,
        lpstrFilter: filter.as_ptr(),
        lpstrFile: path.as_mut_ptr(),
        nMaxFile: path.len() as u32,
        Flags: OFN_NOCHANGEDIR | OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST,
        ..Default::default()
    };
    // SAFETY: path and filter remain allocated for the modal picker.
    if unsafe { GetOpenFileNameW(&mut dialog) } == 0 {
        return None;
    }
    let path = String::from_utf16(&path[..path.iter().position(|ch| *ch == 0)?]).ok()?;
    let file = std::path::Path::new(&path);
    (matches!(
        file.extension()?.to_str()?.to_ascii_lowercase().as_str(),
        "srt" | "ass"
    ) && file.metadata().ok()?.len() <= 8 * 1024 * 1024)
        .then_some(path)
}
#[test]
fn cadence_matches() {
    assert!(fits(24, 23.976) && fits(50, 25.) && fits(60, 29.97));
    assert!(!fits(60, 24.) && !fits(30, 60.));
}
