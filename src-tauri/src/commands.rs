use crate::icons::{cache_custom_icon, extract_and_cache_icon, read_icon_data_url};
use crate::models::{DockAppItem, DockConfig, MonitorInfo, UpdateInfo};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindowBuilder,
};
#[cfg(not(target_os = "macos"))]
use tauri_plugin_dialog::DialogExt;

#[derive(Default)]
pub struct DockRuntimeState {
    pub pending_update: Mutex<Option<UpdateInfo>>,
}

fn config_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("config.json"))
}

fn needs_windows_icon_refresh(item: &DockAppItem) -> bool {
    #[cfg(target_os = "windows")]
    {
        if !Path::new(&item.path).exists() {
            return false;
        }
        match item.icon_cache_file.as_deref() {
            Some(name) if name.starts_with("custom_") || name.starts_with("noarrow_") => false,
            _ => true,
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = item;
        false
    }
}

fn hydrate_icons(app: &AppHandle, config: &mut DockConfig, extract_missing: bool) -> bool {
    let mut updated_cache = false;
    for item in &mut config.apps {
        if let Some(ref cache_file) = item.icon_cache_file {
            item.icon_data_url = read_icon_data_url(app, cache_file);
        }
        let should_extract = extract_missing
            && Path::new(&item.path).exists()
            && (item.icon_data_url.is_none() || needs_windows_icon_refresh(item));
        if should_extract {
            if let Some((cache_file, data_url)) = extract_and_cache_icon(app, &item.path) {
                item.icon_cache_file = Some(cache_file);
                item.icon_data_url = Some(data_url);
                updated_cache = true;
            }
        }
    }
    updated_cache
}

pub fn load_config_internal(app: &AppHandle) -> DockConfig {
    let mut cfg = match config_file_path(app) {
        Ok(path) if path.exists() => fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str::<DockConfig>(&s).ok())
            .unwrap_or_default(),
        _ => DockConfig::default(),
    };
    hydrate_icons(app, &mut cfg, false);
    cfg
}

#[tauri::command]
pub fn load_config(app: AppHandle) -> DockConfig {
    let cfg = load_config_internal(&app);
    let missing_exists = cfg
        .apps
        .iter()
        .any(|a| a.icon_data_url.is_none() || needs_windows_icon_refresh(a));
    if missing_exists {
        let app_handle = app.clone();
        tauri::async_runtime::spawn(async move {
            let mut full = load_config_internal(&app_handle);
            let updated_cache = hydrate_icons(&app_handle, &mut full, true);
            if updated_cache {
                if let Ok(path) = config_file_path(&app_handle) {
                    let mut disk_cfg = full.clone();
                    for item in &mut disk_cfg.apps {
                        item.icon_data_url = None;
                    }
                    if let Ok(json) = serde_json::to_string_pretty(&disk_cfg) {
                        let _ = fs::write(&path, json);
                    }
                }
            }
            let _ = app_handle.emit("config-updated", &full);
        });
    }
    cfg
}

#[tauri::command]
pub fn save_config(app: AppHandle, mut config: DockConfig) -> Result<(), String> {
    let path = config_file_path(&app)?;

    // Strip inline base64 data URLs before writing to disk to keep config.json tiny
    let mut disk_cfg = config.clone();
    for item in &mut disk_cfg.apps {
        item.icon_data_url = None;
    }

    let json = serde_json::to_string_pretty(&disk_cfg).map_err(|e| e.to_string())?;
    fs::write(&path, json).map_err(|e| e.to_string())?;

    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.set_always_on_top(config.always_on_top);
    }

    #[cfg(target_os = "macos")]
    ensure_launch_agent_bundle_id(&app);

    hydrate_icons(&app, &mut config, false);
    let _ = app.emit("config-updated", &config);
    Ok(())
}

/// Ensures the LaunchAgent plist created by `tauri-plugin-autostart` includes
/// `AssociatedBundleIdentifiers` so macOS Login Items displays the app name and
/// icon instead of falling back to the code-signing identity name.
#[cfg(target_os = "macos")]
pub fn ensure_launch_agent_bundle_id(app: &AppHandle) {
    let Some(home) = std::env::var_os("HOME").map(PathBuf::from) else {
        return;
    };
    let app_name = &app.package_info().name;
    let plist_path = home
        .join("Library")
        .join("LaunchAgents")
        .join(format!("{app_name}.plist"));
    if !plist_path.exists() {
        return;
    }

    let Ok(content) = fs::read_to_string(&plist_path) else {
        return;
    };
    let bundle_id = &app.config().identifier;
    let needle = "<string>".to_string() + bundle_id + "</string>";
    if content.contains("<key>AssociatedBundleIdentifiers</key>") && content.contains(&needle) {
        return;
    }

    let key = "<key>AssociatedBundleIdentifiers</key>";
    let updated = if let Some(key_pos) = content.find(key) {
        let after_key = &content[key_pos + key.len()..];
        let trimmed = after_key.trim_start();
        let ws_len = after_key.len() - trimmed.len();
        if let Some(rest) = trimmed.strip_prefix("<array></array>") {
            let mut out = String::with_capacity(content.len() + needle.len());
            out.push_str(&content[..key_pos + key.len()]);
            out.push_str(&after_key[..ws_len]);
            out.push_str("<array>");
            out.push_str(&needle);
            out.push_str("</array>");
            out.push_str(rest);
            Some(out)
        } else if let Some(rest) = trimmed.strip_prefix("<array/>") {
            let mut out = String::with_capacity(content.len() + needle.len());
            out.push_str(&content[..key_pos + key.len()]);
            out.push_str(&after_key[..ws_len]);
            out.push_str("<array>");
            out.push_str(&needle);
            out.push_str("</array>");
            out.push_str(rest);
            Some(out)
        } else {
            None
        }
    } else {
        None
    };

    if let Some(new_content) = updated {
        let _ = fs::write(&plist_path, new_content);
    }
}

fn clean_display_name(path: &str) -> String {
    let p = Path::new(path);
    let raw = p
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("App")
        .to_string();

    for suffix in [".app", ".exe", ".lnk", ".url", ".bat", ".cmd", ".sh"] {
        if raw.to_lowercase().ends_with(suffix) && raw.len() > suffix.len() {
            return raw[..raw.len() - suffix.len()].to_string();
        }
    }
    raw
}

#[cfg(target_os = "windows")]
fn is_windows_desktop_shortcut(app: &AppHandle, p: &Path) -> bool {
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();
    if ext != "lnk" && ext != "url" {
        return false;
    }

    let Some(parent) = p.parent() else {
        return false;
    };
    let parent_norm = parent.to_string_lossy().trim_end_matches(['\\', '/']).to_lowercase();

    let mut desktop_candidates: Vec<String> = Vec::new();
    if let Ok(d) = app.path().desktop_dir() {
        desktop_candidates.push(d.to_string_lossy().trim_end_matches(['\\', '/']).to_lowercase());
    }
    if let Ok(up) = std::env::var("USERPROFILE") {
        desktop_candidates.push(format!("{}\\desktop", up.trim_end_matches('\\').to_lowercase()));
    }
    if let Ok(od) = std::env::var("OneDrive") {
        desktop_candidates.push(format!("{}\\desktop", od.trim_end_matches('\\').to_lowercase()));
    }
    if let Ok(pub_dir) = std::env::var("PUBLIC") {
        desktop_candidates.push(format!("{}\\desktop", pub_dir.trim_end_matches('\\').to_lowercase()));
    }

    desktop_candidates.iter().any(|d| d == &parent_norm)
}

#[tauri::command]
pub fn add_app_from_path(
    app: AppHandle,
    path: String,
    from_drop: Option<bool>,
) -> Result<DockAppItem, String> {
    let trimmed = path.trim().trim_end_matches(['/', '\\']).to_string();
    if trimmed.is_empty() {
        return Err("유효하지 않은 경로입니다.".to_string());
    }

    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let id = format!("app_{}", ts);
    let name = clean_display_name(&trimmed);
    let (icon_cache_file, icon_data_url) = match extract_and_cache_icon(&app, &trimmed) {
        Some((file, url)) => (Some(file), Some(url)),
        None => (None, None),
    };

    #[allow(unused_mut)]
    let mut final_path = trimmed.clone();

    #[cfg(target_os = "windows")]
    if from_drop.unwrap_or(false) {
        let src = Path::new(&trimmed);
        if is_windows_desktop_shortcut(&app, src) {
            if let Ok(data_dir) = app.path().app_data_dir() {
                let shortcuts_dir = data_dir.join("shortcuts");
                if fs::create_dir_all(&shortcuts_dir).is_ok() {
                    if let Some(file_name) = src.file_name() {
                        let dest = shortcuts_dir.join(format!("{}_{}", id, file_name.to_string_lossy()));
                        if fs::rename(src, &dest).is_ok() {
                            final_path = dest.to_string_lossy().to_string();
                        } else if fs::copy(src, &dest).is_ok() {
                            let _ = fs::remove_file(src);
                            final_path = dest.to_string_lossy().to_string();
                        }
                    }
                }
            }
        }
    }

    let _ = from_drop;

    Ok(DockAppItem {
        id,
        name,
        path: final_path,
        icon_cache_file,
        icon_data_url,
    })
}

#[tauri::command]
pub fn set_custom_icon(
    app: AppHandle,
    app_id: String,
    image_path: String,
) -> Result<(String, String), String> {
    cache_custom_icon(&app, &app_id, &image_path)
}

#[tauri::command]
pub fn launch_app(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    if !target.exists() {
        return Err(format!("경로를 찾을 수 없습니다: {}", path));
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("실행 실패: {}", e))?;
        return Ok(());
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        Command::new("cmd")
            .creation_flags(CREATE_NO_WINDOW)
            .args(["/C", "start", "", &path])
            .spawn()
            .map_err(|e| format!("실행 실패: {}", e))?;
        return Ok(());
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("실행 실패: {}", e))?;
        Ok(())
    }
}

#[tauri::command]
pub fn reveal_in_folder(path: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .args(["-R", &path])
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }

    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(format!("/select,{}", path))
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        if let Some(parent) = Path::new(&path).parent() {
            Command::new("xdg-open")
                .arg(parent)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        Ok(())
    }
}

#[tauri::command]
pub fn check_paths_exist(paths: Vec<String>) -> Vec<bool> {
    paths.into_iter().map(|p| Path::new(&p).exists()).collect()
}

#[cfg(target_os = "macos")]
fn run_macos_open_panel(
    app: &AppHandle,
    title: String,
    multiple: bool,
    extensions: Option<Vec<String>>,
) -> Result<Vec<String>, String> {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSApplication, NSModalPanelWindowLevel, NSModalResponseOK, NSOpenPanel};
    use objc2_foundation::{NSArray, NSString};
    use objc2_uniform_type_identifiers::UTType;
    use std::sync::mpsc;

    let (tx, rx) = mpsc::channel();
    app.run_on_main_thread(move || {
        let Some(mtm) = MainThreadMarker::new() else {
            let _ = tx.send(Vec::new());
            return;
        };

        let ns_app = NSApplication::sharedApplication(mtm);
        #[allow(deprecated)]
        ns_app.activateIgnoringOtherApps(true);

        let panel = NSOpenPanel::openPanel(mtm);
        panel.setTitle(Some(&NSString::from_str(&title)));
        panel.setCanChooseFiles(true);
        panel.setCanChooseDirectories(false);
        panel.setAllowsMultipleSelection(multiple);
        panel.setTreatsFilePackagesAsDirectories(false);
        panel.setMovable(true);
        panel.setMovableByWindowBackground(true);
        panel.setLevel(NSModalPanelWindowLevel);

        if let Some(exts) = extensions {
            let types: Vec<_> = exts
                .iter()
                .filter_map(|ext| UTType::typeWithFilenameExtension(&NSString::from_str(ext)))
                .collect();
            if !types.is_empty() {
                let arr = NSArray::from_retained_slice(&types);
                panel.setAllowedContentTypes(&arr);
            }
        }

        let response = panel.runModal();
        let mut results = Vec::new();
        if response == NSModalResponseOK {
            let urls = panel.URLs();
            for url in urls {
                if let Some(p) = url.path() {
                    results.push(p.to_string());
                }
            }
        }
        let _ = tx.send(results);
    })
    .map_err(|e| e.to_string())?;

    Ok(rx.recv().unwrap_or_default())
}

#[tauri::command]
pub async fn pick_app_files(app: AppHandle, title: String) -> Result<Vec<String>, String> {
    #[cfg(target_os = "macos")]
    {
        return tauri::async_runtime::spawn_blocking(move || {
            run_macos_open_panel(&app, title, true, None)
        })
        .await
        .map_err(|e| e.to_string())?;
    }

    #[cfg(not(target_os = "macos"))]
    {
        tauri::async_runtime::spawn_blocking(move || {
            let files = app.dialog().file().set_title(&title).blocking_pick_files();
            files
                .unwrap_or_default()
                .into_iter()
                .filter_map(|fp| fp.into_path().ok())
                .map(|p| p.to_string_lossy().to_string())
                .collect::<Vec<_>>()
        })
        .await
        .map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub async fn pick_image_file(app: AppHandle, title: String) -> Result<Option<String>, String> {
    #[cfg(target_os = "macos")]
    {
        let exts = vec![
            "png".to_string(),
            "jpg".to_string(),
            "jpeg".to_string(),
            "webp".to_string(),
            "svg".to_string(),
            "icns".to_string(),
        ];
        return tauri::async_runtime::spawn_blocking(move || {
            run_macos_open_panel(&app, title, false, Some(exts))
                .map(|mut v| v.pop())
        })
        .await
        .map_err(|e| e.to_string())?;
    }

    #[cfg(not(target_os = "macos"))]
    {
        tauri::async_runtime::spawn_blocking(move || {
            app.dialog()
                .file()
                .set_title(&title)
                .add_filter("Images", &["png", "jpg", "jpeg", "webp", "svg", "icns"])
                .blocking_pick_file()
                .and_then(|fp| fp.into_path().ok())
                .map(|p| p.to_string_lossy().to_string())
        })
        .await
        .map_err(|e| e.to_string())
    }
}

static OPENING_SETTINGS: AtomicBool = AtomicBool::new(false);
static OPENING_UPDATE: AtomicBool = AtomicBool::new(false);

fn apply_macos_dark_appearance(app: &AppHandle, win: &tauri::WebviewWindow) {
    #[cfg(target_os = "macos")]
    {
        let win_clone = win.clone();
        let _ = app.run_on_main_thread(move || {
            use objc2_app_kit::{
                NSAppearance, NSAppearanceCustomization, NSAppearanceNameDarkAqua, NSColor,
                NSWindow,
            };
            if let Ok(ptr) = win_clone.ns_window() {
                let ns_win = unsafe { &*(ptr as *const NSWindow) };
                let dark = unsafe { NSAppearance::appearanceNamed(NSAppearanceNameDarkAqua) };
                ns_win.setAppearance(dark.as_deref());
                let bg = NSColor::colorWithSRGBRed_green_blue_alpha(0.094, 0.094, 0.106, 1.0);
                ns_win.setBackgroundColor(Some(&bg));
            }
        });
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, win);
    }
}

#[tauri::command]
pub async fn close_settings_window(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("settings") {
        let _ = win.destroy();
    }
    OPENING_SETTINGS.store(false, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub async fn open_settings_window(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("settings") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
        return Ok(());
    }

    if OPENING_SETTINGS
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Ok(());
    }

    let title = if crate::is_korean_locale() {
        "독도 (Dock-do) 설정"
    } else {
        "Dock-do Settings"
    };

    let build_res = WebviewWindowBuilder::new(
        &app,
        "settings",
        WebviewUrl::App("settings.html".into()),
    )
    .initialization_script("window.__DOCKDO_WINDOW__ = 'settings';")
    .title(title)
    .theme(Some(tauri::Theme::Dark))
    .inner_size(520.0, 680.0)
    .min_inner_size(460.0, 540.0)
    .resizable(true)
    .center()
    .build();

    OPENING_SETTINGS.store(false, Ordering::SeqCst);
    let win = build_res.map_err(|e| e.to_string())?;

    apply_macos_dark_appearance(&app, &win);

    let _ = win.set_focus();
    Ok(())
}

#[tauri::command]
pub async fn open_update_window(app: AppHandle, update_info: UpdateInfo) -> Result<(), String> {
    if let Some(state) = app.try_state::<DockRuntimeState>() {
        if let Ok(mut guard) = state.pending_update.lock() {
            *guard = Some(update_info);
        }
    }

    if let Some(win) = app.get_webview_window("update") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
        return Ok(());
    }

    if OPENING_UPDATE
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Ok(());
    }

    let title = if crate::is_korean_locale() {
        "업데이트 알림 - 독도 (Dock-do)"
    } else {
        "Update Available - Dock-do"
    };

    let build_res = WebviewWindowBuilder::new(
        &app,
        "update",
        WebviewUrl::App("update.html".into()),
    )
    .initialization_script("window.__DOCKDO_WINDOW__ = 'update';")
    .title(title)
    .theme(Some(tauri::Theme::Dark))
    .inner_size(520.0, 560.0)
    .min_inner_size(440.0, 420.0)
    .resizable(true)
    .always_on_top(true)
    .center()
    .build();

    OPENING_UPDATE.store(false, Ordering::SeqCst);
    let win = build_res.map_err(|e| e.to_string())?;

    apply_macos_dark_appearance(&app, &win);

    let _ = win.set_focus();
    Ok(())
}

#[tauri::command]
pub fn get_pending_update(app: AppHandle) -> Option<UpdateInfo> {
    app.try_state::<DockRuntimeState>()
        .and_then(|s| s.pending_update.lock().ok().and_then(|g| g.clone()))
}

#[tauri::command]
pub fn exit_app(app: AppHandle) {
    for (_, w) in app.webview_windows() {
        let _ = w.destroy();
    }
    app.exit(0);
    std::process::exit(0);
}

fn make_monitor_id(m: &tauri::Monitor, idx: usize) -> String {
    let base = m
        .name()
        .cloned()
        .unwrap_or_else(|| format!("Display {}", idx + 1));
    let mp = m.position();
    format!("{}@{},{}", base, mp.x, mp.y)
}

#[tauri::command]
pub fn list_monitors(app: AppHandle) -> Vec<MonitorInfo> {
    let Some(win) = app.get_webview_window("main") else {
        return Vec::new();
    };
    let monitors = win.available_monitors().unwrap_or_default();
    let primary_pos = win.primary_monitor().ok().flatten().map(|p| *p.position());

    monitors
        .iter()
        .enumerate()
        .map(|(idx, m)| {
            let s = m.scale_factor();
            let ms = m.size();
            let mp = m.position();
            let is_primary = primary_pos.map(|pp| pp == *mp).unwrap_or(idx == 0);
            let name = m
                .name()
                .cloned()
                .unwrap_or_else(|| format!("Display {}", idx + 1));
            MonitorInfo {
                id: make_monitor_id(m, idx),
                name,
                is_primary,
                width: (ms.width as f64 / s).round() as u32,
                height: (ms.height as f64 / s).round() as u32,
            }
        })
        .collect()
}

#[tauri::command]
pub fn update_dock_geometry(
    app: AppHandle,
    width: f64,
    height: f64,
    position_mode: String,
    alignment: String,
    edge_offset: f64,
    floating_x: Option<f64>,
    floating_y: Option<f64>,
    restore_floating_pos: bool,
    resizable: bool,
    target_monitor: Option<String>,
    move_to_target_monitor: bool,
) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "main 창을 찾을 수 없습니다.".to_string())?;

    let _ = win.set_resizable(resizable);

    let win_scale = win.scale_factor().unwrap_or(1.0);
    let current_pos = win
        .outer_position()
        .ok()
        .map(|p| (p.x as f64 / win_scale, p.y as f64 / win_scale));

    let monitors = win.available_monitors().unwrap_or_default();
    let monitor_rect = |m: &tauri::Monitor| -> (f64, f64, f64, f64) {
        let s = m.scale_factor();
        let mp = m.position();
        let ms = m.size();
        (
            mp.x as f64 / s,
            mp.y as f64 / s,
            ms.width as f64 / s,
            ms.height as f64 / s,
        )
    };

    let primary = win
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| monitors.first().cloned());

    let selected_monitor = target_monitor
        .as_deref()
        .and_then(|tid| {
            monitors
                .iter()
                .enumerate()
                .find(|(idx, m)| make_monitor_id(m, *idx) == tid)
                .map(|(_, m)| m.clone())
        })
        .or_else(|| primary.clone());

    let find_monitor_for_point = |lx: f64, ly: f64| {
        monitors
            .iter()
            .find(|m| {
                let (mx, my, mw, mh) = monitor_rect(m);
                lx >= mx && lx < mx + mw && ly >= my && ly < my + mh
            })
            .cloned()
            .or_else(|| selected_monitor.clone())
    };

    if position_mode == "floating" {
        let target = if restore_floating_pos {
            floating_x.zip(floating_y).or(current_pos)
        } else {
            current_pos.or_else(|| floating_x.zip(floating_y))
        };

        let target_mon = if move_to_target_monitor {
            selected_monitor.clone()
        } else {
            match target {
                Some((tx, ty)) => find_monitor_for_point(tx, ty),
                None => selected_monitor.clone(),
            }
        };

        let (mon_x, mon_y, mon_w, mon_h) = target_mon
            .as_ref()
            .map(monitor_rect)
            .unwrap_or((0.0, 0.0, 1440.0, 900.0));

        let clamped_w = width.min((mon_w - edge_offset * 2.0).max(120.0));
        let clamped_h = height.min((mon_h - edge_offset * 2.0).max(90.0));

        let _ = win.set_size(LogicalSize::new(clamped_w, clamped_h));

        let (x, y) = if move_to_target_monitor {
            (
                mon_x + (mon_w - clamped_w) / 2.0,
                mon_y + (mon_h - clamped_h) / 2.0,
            )
        } else if let Some((tx, ty)) = target {
            let max_x = (mon_x + mon_w - clamped_w).max(mon_x);
            let max_y = (mon_y + mon_h - clamped_h).max(mon_y);
            (tx.clamp(mon_x, max_x), ty.clamp(mon_y, max_y))
        } else {
            (
                mon_x + (mon_w - clamped_w) / 2.0,
                mon_y + (mon_h - clamped_h) / 2.0,
            )
        };
        let _ = win.set_position(LogicalPosition::new(x, y));

        if restore_floating_pos {
            let _ = win.show();
        }
        return Ok(());
    }

    // Docked modes (top / bottom / left / right) anchor cleanly on the selected monitor (or primary)
    let (mon_x, mon_y, mon_w, mon_h) = selected_monitor
        .as_ref()
        .map(monitor_rect)
        .unwrap_or((0.0, 0.0, 1440.0, 900.0));

    let clamped_w = width.min((mon_w - edge_offset * 2.0).max(120.0));
    let clamped_h = height.min((mon_h - edge_offset * 2.0).max(90.0));

    let _ = win.set_size(LogicalSize::new(clamped_w, clamped_h));

    let calc_axis = |origin: f64, span: f64, item: f64, align: &str| -> f64 {
        match align {
            "start" => origin + edge_offset,
            "end" => origin + span - item - edge_offset,
            _ => origin + (span - item) / 2.0,
        }
    };

    let (x, y) = match position_mode.as_str() {
        "top" => (
            calc_axis(mon_x, mon_w, clamped_w, &alignment),
            mon_y + edge_offset + 28.0,
        ),
        "left" => (
            mon_x + edge_offset,
            calc_axis(mon_y, mon_h, clamped_h, &alignment),
        ),
        "right" => (
            mon_x + mon_w - clamped_w - edge_offset,
            calc_axis(mon_y, mon_h, clamped_h, &alignment),
        ),
        _ => (
            calc_axis(mon_x, mon_w, clamped_w, &alignment),
            mon_y + mon_h - clamped_h - edge_offset,
        ),
    };

    let _ = win.set_position(LogicalPosition::new(x, y));
    if restore_floating_pos {
        let _ = win.show();
    }
    Ok(())
}

#[tauri::command]
pub fn move_dock_to_monitor(
    app: AppHandle,
    target_monitor: String,
    position_mode: String,
    alignment: String,
    edge_offset: f64,
) -> Result<(f64, f64), String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "main 창을 찾을 수 없습니다.".to_string())?;

    let win_scale = win.scale_factor().unwrap_or(1.0);
    let win_size = win.outer_size().map_err(|e| e.to_string())?;
    let clamped_w = win_size.width as f64 / win_scale;
    let clamped_h = win_size.height as f64 / win_scale;

    let monitors = win.available_monitors().unwrap_or_default();
    let monitor_rect = |m: &tauri::Monitor| -> (f64, f64, f64, f64) {
        let s = m.scale_factor();
        let mp = m.position();
        let ms = m.size();
        (
            mp.x as f64 / s,
            mp.y as f64 / s,
            ms.width as f64 / s,
            ms.height as f64 / s,
        )
    };

    let selected = monitors
        .iter()
        .enumerate()
        .find(|(idx, m)| make_monitor_id(m, *idx) == target_monitor)
        .map(|(_, m)| m.clone())
        .or_else(|| win.primary_monitor().ok().flatten())
        .or_else(|| monitors.first().cloned());

    let (mon_x, mon_y, mon_w, mon_h) = selected
        .as_ref()
        .map(monitor_rect)
        .unwrap_or((0.0, 0.0, 1440.0, 900.0));

    let calc_axis = |origin: f64, span: f64, item: f64, align: &str| -> f64 {
        match align {
            "start" => origin + edge_offset,
            "end" => origin + span - item - edge_offset,
            _ => origin + (span - item) / 2.0,
        }
    };

    let (x, y) = match position_mode.as_str() {
        "floating" => (
            mon_x + (mon_w - clamped_w) / 2.0,
            mon_y + (mon_h - clamped_h) / 2.0,
        ),
        "top" => (
            calc_axis(mon_x, mon_w, clamped_w, &alignment),
            mon_y + edge_offset + 28.0,
        ),
        "left" => (
            mon_x + edge_offset,
            calc_axis(mon_y, mon_h, clamped_h, &alignment),
        ),
        "right" => (
            mon_x + mon_w - clamped_w - edge_offset,
            calc_axis(mon_y, mon_h, clamped_h, &alignment),
        ),
        _ => (
            calc_axis(mon_x, mon_w, clamped_w, &alignment),
            mon_y + mon_h - clamped_h - edge_offset,
        ),
    };

    let _ = win.set_position(LogicalPosition::new(x, y));
    Ok((x, y))
}

static FREE_RESIZING: AtomicBool = AtomicBool::new(false);

fn is_left_mouse_down() -> bool {
    #[cfg(target_os = "macos")]
    {
        use objc2_app_kit::NSEvent;
        (NSEvent::pressedMouseButtons() & 1) == 1
    }
    #[cfg(target_os = "windows")]
    {
        #[link(name = "user32")]
        unsafe extern "system" {
            fn GetAsyncKeyState(v_key: i32) -> i16;
        }
        let state = unsafe { GetAsyncKeyState(0x01) };
        (state as u16 & 0x8000) != 0
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        true
    }
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct FreeResizeEnd {
    width: f64,
    height: f64,
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn start_free_resize(
    app: AppHandle,
    direction: String,
    icon_size: f64,
    icon_gap: f64,
    dock_padding: f64,
    border_width: f64,
    item_count: u32,
    extra_w: f64,
    extra_h: f64,
) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "main 창을 찾을 수 없습니다.".to_string())?;

    if FREE_RESIZING.swap(true, Ordering::SeqCst) {
        return Ok(());
    }

    let scale = win.scale_factor().unwrap_or(1.0);
    let start_size = win
        .inner_size()
        .map(|s| (s.width as f64 / scale, s.height as f64 / scale))
        .map_err(|e| {
            FREE_RESIZING.store(false, Ordering::SeqCst);
            e.to_string()
        })?;
    let start_cursor = app.cursor_position().map_err(|e| {
        FREE_RESIZING.store(false, Ordering::SeqCst);
        e.to_string()
    })?;

    let resize_x = direction == "East" || direction == "SouthEast";
    let resize_y = direction == "South" || direction == "SouthEast";
    let item_count = item_count.max(1) as f64;
    let min_dock_w = icon_size + dock_padding * 2.0 + border_width * 2.0;

    let app_handle = app.clone();
    std::thread::spawn(move || {
        let mut last = (start_size.0.round(), start_size.1.round());
        loop {
            std::thread::sleep(std::time::Duration::from_millis(8));
            if !FREE_RESIZING.load(Ordering::SeqCst) || !is_left_mouse_down() {
                break;
            }
            let Ok(cursor) = app_handle.cursor_position() else {
                continue;
            };
            let dx = if resize_x { (cursor.x - start_cursor.x) / scale } else { 0.0 };
            let dy = if resize_y { (cursor.y - start_cursor.y) / scale } else { 0.0 };

            let dock_w = (start_size.0 - extra_w + dx).max(min_dock_w).round();
            let inner_w = (dock_w - dock_padding * 2.0 - border_width * 2.0).max(icon_size);
            let cols = ((inner_w + icon_gap) / (icon_size + icon_gap)).floor().max(1.0);
            let rows = (item_count / cols).ceil().max(1.0);
            let min_dock_h = rows * icon_size
                + (rows - 1.0).max(0.0) * icon_gap
                + dock_padding * 2.0
                + border_width * 2.0;
            let dock_h = (start_size.1 - extra_h + dy).max(min_dock_h).round();

            let next = (dock_w + extra_w, dock_h + extra_h);
            if next != last {
                last = next;
                if let Some(w) = app_handle.get_webview_window("main") {
                    let _ = w.set_size(LogicalSize::new(next.0, next.1));
                }
            }
        }
        FREE_RESIZING.store(false, Ordering::SeqCst);
        let _ = app_handle.emit(
            "free-resize-end",
            FreeResizeEnd {
                width: last.0,
                height: last.1,
            },
        );
    });

    Ok(())
}

#[tauri::command]
pub fn stop_free_resize() {
    FREE_RESIZING.store(false, Ordering::SeqCst);
}

pub fn activate_main_window_native(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };

    #[cfg(target_os = "macos")]
    {
        let app_handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            use objc2::MainThreadMarker;
            use objc2_app_kit::{NSApplication, NSWindow};
            if let Some(mtm) = MainThreadMarker::new() {
                let ns_app = NSApplication::sharedApplication(mtm);
                if ns_app.modalWindow().is_some() {
                    return;
                }
                ns_app.activate();
                #[allow(deprecated)]
                ns_app.activateIgnoringOtherApps(true);
                if let Some(w) = app_handle.get_webview_window("main") {
                    if let Ok(ptr) = w.ns_window() {
                        let ns_win = unsafe { &*(ptr as *const NSWindow) };
                        ns_win.orderFrontRegardless();
                        ns_win.makeKeyAndOrderFront(None);
                    }
                }
            }
        });
    }

    let _ = win.show();
    let _ = win.set_focus();
}

#[tauri::command]
pub fn get_main_window_position(app: AppHandle) -> Result<(f64, f64), String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "main 창을 찾을 수 없습니다.".to_string())?;
    let scale = win.scale_factor().unwrap_or(1.0);
    let pos = win.outer_position().map_err(|e| e.to_string())?;
    Ok((pos.x as f64 / scale, pos.y as f64 / scale))
}
