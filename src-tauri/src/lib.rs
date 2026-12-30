mod commands;
mod icons;
mod models;
mod window_reserve;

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
                commands::ensure_launch_agent_bundle_id(app.handle());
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
                        window_reserve::cleanup_on_exit(app);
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
            if let Some(main_win) = app.get_webview_window("main") {
                let _ = main_win.set_always_on_top(cfg.always_on_top);
                let _ = main_win.set_shadow(false);
                if cfg.position_mode == "floating" {
                    if let (Some(fx), Some(fy)) = (cfg.floating_x, cfg.floating_y) {
                        let _ = main_win.set_position(LogicalPosition::new(fx, fy));
                    }
                }
            }

            commands::start_monitor_watcher(app.handle().clone());
            commands::start_cursor_passthrough_watcher(app.handle().clone());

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
            commands::check_apps_running,
            commands::set_auto_hide_state,
            commands::set_dock_ignore_cursor,
            commands::check_accessibility_permission,
            commands::request_accessibility_permission,
            commands::set_reserve_screen_area,
            commands::sync_main_always_on_top,
            commands::set_settings_window_theme,
            commands::update_cursor_passthrough,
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
            commands::get_main_window_position,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Dock-do");
}
