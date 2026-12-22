//! Starts the computer's own dictation. Joy never hears the microphone.

#[cfg(target_os = "windows")]
fn start() -> Result<(), String> {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, SendInput, VK_H, VK_LWIN,
    };
    // Windows opens voice typing with Windows+H, and offers no other way to ask for it.
    let key = |code: u16, up: bool| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: code,
                wScan: 0,
                dwFlags: if up { KEYEVENTF_KEYUP } else { 0 },
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };
    let keys = [
        key(VK_LWIN, false),
        key(VK_H, false),
        key(VK_H, true),
        key(VK_LWIN, true),
    ];
    // SAFETY: the array outlives the call, and the count and size describe it.
    let sent = unsafe { SendInput(keys.len() as u32, keys.as_ptr(), size_of::<INPUT>() as i32) };
    if sent as usize == keys.len() {
        Ok(())
    } else {
        Err("Windows did not open voice typing. Press the Windows key and H.".into())
    }
}

#[cfg(target_os = "macos")]
fn start() -> Result<(), String> {
    use objc2::{MainThreadMarker, sel};
    use objc2_app_kit::NSApplication;
    let main = MainThreadMarker::new().ok_or("Dictation could not be started.")?;
    let app = NSApplication::sharedApplication(main);
    // The same action as Edit, Start Dictation in every Mac app.
    // SAFETY: the action takes one object, the sender, and it may be nil.
    let taken = unsafe { app.sendAction_to_from(sel!(startDictation:), None, None) };
    if taken {
        Ok(())
    } else {
        Err("Turn on Dictation in System Settings, under Keyboard, then try again.".into())
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn start() -> Result<(), String> {
    Err("This computer has no dictation that Joy can start.".into())
}

#[tauri::command]
pub async fn start_dictation(app: tauri::AppHandle) -> Result<(), String> {
    let (tell, told) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tell.send(start());
    })
    .map_err(|error| error.to_string())?;
    told.recv()
        .unwrap_or_else(|_| Err("Dictation could not be started.".into()))
}
