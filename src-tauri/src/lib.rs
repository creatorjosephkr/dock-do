mod commands;
mod icons;
mod models;

use std::process::Command;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    LogicalPosition, Manager,
};
use tauri_plugin_autostart::MacosLauncher;

pub fn is_korean_locale() -> bool {
    if let Ok(lang) = std::env::var("LANG") {
        if lang.to_lowercase().starts_with("ko") {
            return true;
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(out) = Command::new("defaults")
            .args(["read", "-g", "AppleLanguages"])
            .output()
        {
            let text = String::from_utf8_lossy(&out.stdout).to_lowercase();
            if let Some(first_quote) = text.find('"') {
                let rest = &text[first_quote + 1..];
                if rest.starts_with("ko") {
                    return true;
                }
            }
        }
    }
    #[cfg(target_os = "windows")]
    {
        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn GetUserDefaultUILanguage() -> u16;
        }
        let lang_id = unsafe { GetUserDefaultUILanguage() };
        if (lang_id & 0x03FF) == 0x12 {
            return true;
        }
    }
    false
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(commands::DockRuntimeState::default())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            commands::activate_main_window_native(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![]),
        ))
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                app.set_activation_policy(tauri::ActivationPolicy::Accessory);
                use objc2::MainThreadMarker;
                use objc2_app_kit::{NSAppearance, NSAppearanceNameDarkAqua, NSApplication};
                if let Some(mtm) = MainThreadMarker::new() {
                    let ns_app = NSApplication::sharedApplication(mtm);
                    let dark = unsafe { NSAppearance::appearanceNamed(NSAppearanceNameDarkAqua) };
                    ns_app.setAppearance(dark.as_deref());
                }
            }

            let ko = is_korean_locale();
            let toggle_label = if ko { "독도 표시 / 숨기기" } else { "Show / Hide Dock-do" };
            let settings_label = if ko { "설정 열기" } else { "Settings" };
            let quit_label = if ko { "독도 종료" } else { "Quit Dock-do" };
            let tooltip_label = if ko { "독도 (Dock-do)" } else { "Dock-do" };

            let show_i = MenuItem::with_id(app, "toggle_dock", toggle_label, true, None::<&str>)?;
            let settings_i = MenuItem::with_id(app, "open_settings", settings_label, true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", quit_label, true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &settings_i, &quit_i])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip(tooltip_label)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "toggle_dock" => {
                        if let Some(win) = app.get_webview_window("main") {
                            if win.is_visible().unwrap_or(true) {
                                let _ = win.hide();
                            } else {
                                let _ = win.show();
                                let _ = win.set_focus();
                            }
                        }
                    }
                    "open_settings" => {
                        let app_handle = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = commands::open_settings_window(app_handle).await;
                        });
                    }
                    "quit" => {
                        for (_, w) in app.webview_windows() {
                            let _ = w.destroy();
                        }
                        app.exit(0);
                        std::process::exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            let _tray = tray_builder.build(app)?;

            let cfg = commands::load_config_internal(app.handle());
            if let Some(state) = app.try_state::<commands::DockRuntimeState>() {
                if let Ok(mut guard) = state.always_on_top.lock() {
                    *guard = cfg.always_on_top;
                }
            }
            if let Some(main_win) = app.get_webview_window("main") {
                let _ = main_win.set_always_on_top(cfg.always_on_top);
                let _ = main_win.set_shadow(false);
                if cfg.position_mode == "floating" {
                    if let (Some(fx), Some(fy)) = (cfg.floating_x, cfg.floating_y) {
                        let _ = main_win.set_position(LogicalPosition::new(fx, fy));
                    }
                }
            }

            #[cfg(target_os = "macos")]
            {
                let app_handle = app.handle().clone();
                std::thread::spawn(move || {
                    use std::sync::{
                        atomic::{AtomicBool, Ordering},
                        Arc,
                    };
                    use std::time::Duration;

                    let was_inside = Arc::new(AtomicBool::new(false));
                    loop {
                        std::thread::sleep(Duration::from_millis(80));
                        let handle = app_handle.clone();
                        let prev_inside = was_inside.clone();
                        let _ = app_handle.run_on_main_thread(move || {
                            use objc2::MainThreadMarker;
                            use objc2_app_kit::{NSApplication, NSEvent, NSWindow};
                            use tauri::Emitter;

                            let Some(mtm) = MainThreadMarker::new() else {
                                return;
                            };
                            let ns_app = NSApplication::sharedApplication(mtm);
                            if ns_app.modalWindow().is_some() {
                                return;
                            }

                            let Some(win) = handle.get_webview_window("main") else {
                                return;
                            };
                            if !win.is_visible().unwrap_or(false) {
                                prev_inside.store(false, Ordering::Relaxed);
                                return;
                            }

                            let Ok(ptr) = win.ns_window() else {
                                return;
                            };
                            let ns_win = unsafe { &*(ptr as *const NSWindow) };
                            let frame = ns_win.frame();

                            let (pad_l, pad_t, dock_w, dock_h) = handle
                                .try_state::<commands::DockRuntimeState>()
                                .and_then(|s| s.dock_inset.lock().ok().map(|g| *g))
                                .unwrap_or((0.0, 0.0, 0.0, 0.0));

                            let (rx, ry, rw, rh) = if dock_w > 0.0 && dock_h > 0.0 {
                                let x = frame.origin.x + pad_l;
                                let top_y = frame.origin.y + frame.size.height - pad_t;
                                let y = top_y - dock_h;
                                (x, y, dock_w, dock_h)
                            } else {
                                (
                                    frame.origin.x,
                                    frame.origin.y,
                                    frame.size.width,
                                    frame.size.height,
                                )
                            };

                            let mouse = NSEvent::mouseLocation();
                            let inside = mouse.x >= rx
                                && mouse.x <= rx + rw
                                && mouse.y >= ry
                                && mouse.y <= ry + rh;

                            let prev = prev_inside.swap(inside, Ordering::Relaxed);
                            let always_on_top = handle
                                .try_state::<commands::DockRuntimeState>()
                                .and_then(|s| s.always_on_top.lock().ok().map(|g| *g))
                                .unwrap_or(true);

                            if !prev && inside {
                                if !always_on_top {
                                    let _ = win.set_always_on_top(true);
                                }
                                if !ns_win.isKeyWindow() || !ns_app.isActive() {
                                    ns_app.activate();
                                    #[allow(deprecated)]
                                    ns_app.activateIgnoringOtherApps(true);
                                    ns_win.orderFrontRegardless();
                                    ns_win.makeKeyAndOrderFront(None);
                                    let _ = win.set_focus();
                                }
                                let _ = win.emit("dock-hover-state", true);
                            } else if prev && !inside {
                                if !always_on_top {
                                    let _ = win.set_always_on_top(false);
                                }
                                let _ = win.emit("dock-hover-state", false);
                            }
                        });
                    }
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::load_config,
            commands::save_config,
            commands::add_app_from_path,
            commands::set_custom_icon,
            commands::launch_app,
            commands::reveal_in_folder,
            commands::check_paths_exist,
            commands::pick_app_files,
            commands::pick_image_file,
            commands::open_settings_window,
            commands::close_settings_window,
            commands::open_update_window,
            commands::get_pending_update,
            commands::exit_app,
            commands::start_free_resize,
            commands::stop_free_resize,
            commands::list_monitors,
            commands::move_dock_to_monitor,
            commands::update_dock_geometry,
            commands::activate_dock_window,
            commands::get_main_window_position,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Dock-do");
}
