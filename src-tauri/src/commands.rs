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

#[derive(Clone, Default)]
pub struct AutoHideConfig {
    pub enabled: bool,
    pub position_mode: String,
    pub hold_visible: bool,
    pub is_hidden: bool,
    pub mon_x: f64,
    pub mon_y: f64,
    pub mon_w: f64,
    pub mon_h: f64,
    pub win_x: f64,
    pub win_y: f64,
    pub win_w: f64,
    pub win_h: f64,
}

#[derive(Clone, Default)]
pub struct CursorPassThroughState {
    pub pad_top: f64,
    pub pad_bottom: f64,
    pub pad_left: f64,
    pub pad_right: f64,
    pub hold_capture: bool,
}

#[derive(Default)]
pub struct DockRuntimeState {
    pub pending_update: Mutex<Option<UpdateInfo>>,
    pub auto_hide: Mutex<AutoHideConfig>,
    pub cursor_passthrough: Mutex<CursorPassThroughState>,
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
    if config.auto_hide && config.always_on_top {
        config.always_on_top = false;
    }

    let path = config_file_path(&app)?;

    // Strip inline base64 data URLs before writing to disk to keep config.json tiny
    let mut disk_cfg = config.clone();
    for item in &mut disk_cfg.apps {
        item.icon_data_url = None;
    }

    let json = serde_json::to_string_pretty(&disk_cfg).map_err(|e| e.to_string())?;
    fs::write(&path, json).map_err(|e| e.to_string())?;

    if let Some(main_win) = app.get_webview_window("main") {
        let settings_open = app.get_webview_window("settings").is_some();
        let _ = main_win.set_always_on_top(if settings_open {
            false
        } else {
            config.always_on_top
        });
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

#[tauri::command]
pub fn check_apps_running(paths: Vec<String>) -> Vec<bool> {
    if paths.is_empty() {
        return Vec::new();
    }

    #[cfg(target_os = "macos")]
    {
        use objc2_app_kit::NSWorkspace;
        use std::collections::HashSet;

        let mut running_paths: HashSet<String> = HashSet::new();
        let workspace = NSWorkspace::sharedWorkspace();
        let running = workspace.runningApplications();
        for app in running.iter() {
            if let Some(url) = app.bundleURL() {
                if let Some(ns_path) = url.path() {
                    let s = ns_path.to_string();
                    let norm = s.trim_end_matches('/').to_lowercase();
                    running_paths.insert(norm);
                    if let Ok(canon) = fs::canonicalize(&s) {
                        let c = canon.to_string_lossy().trim_end_matches('/').to_lowercase();
                        running_paths.insert(c);
                    }
                }
            }
        }

        return paths
            .into_iter()
            .map(|p| {
                let norm = p.trim().trim_end_matches('/').to_lowercase();
                if running_paths.contains(&norm) {
                    return true;
                }
                if let Ok(canon) = fs::canonicalize(p.trim()) {
                    let c = canon.to_string_lossy().trim_end_matches('/').to_lowercase();
                    if running_paths.contains(&c) {
                        return true;
                    }
                }
                false
            })
            .collect();
    }

    #[cfg(target_os = "windows")]
    {
        use std::collections::HashSet;
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;

        let mut running_names: HashSet<String> = HashSet::new();
        if let Ok(out) = Command::new("tasklist")
            .creation_flags(CREATE_NO_WINDOW)
            .args(["/FO", "CSV", "/NH"])
            .output()
        {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                let trimmed = line.trim();
                if let Some(rest) = trimmed.strip_prefix('"') {
                    if let Some(end) = rest.find('"') {
                        running_names.insert(rest[..end].to_lowercase());
                    }
                }
            }
        }

        return paths
            .into_iter()
            .map(|p| {
                let name = Path::new(&p)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("")
                    .to_lowercase();
                if name.is_empty() {
                    return false;
                }
                running_names.contains(&name)
                    || running_names.contains(&format!("{}.exe", name.trim_end_matches(".lnk")))
            })
            .collect();
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        vec![false; paths.len()]
    }
}

static AUTO_HIDE_THREAD_ACTIVE: AtomicBool = AtomicBool::new(false);

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AutoHideStateEvent {
    hidden: bool,
}

#[tauri::command]
pub fn set_auto_hide_state(
    app: AppHandle,
    enabled: bool,
    position_mode: String,
    hold_visible: bool,
) -> Result<(), String> {
    let is_docked = position_mode != "floating";
    let active = enabled && is_docked;

    if let Some(state) = app.try_state::<DockRuntimeState>() {
        if let Ok(mut guard) = state.auto_hide.lock() {
            guard.enabled = active;
            guard.position_mode = position_mode;
            guard.hold_visible = hold_visible;
        }
    }

    if !active {
        if let Some(win) = app.get_webview_window("main") {
            let _ = win.set_ignore_cursor_events(false);
        }
        let settings_open = app.get_webview_window("settings").is_some();
        if !settings_open {
            restore_main_always_on_top(&app);
        }
        let _ = app.emit("auto-hide-state", AutoHideStateEvent { hidden: false });
        return Ok(());
    }

    ensure_auto_hide_poller(app);
    Ok(())
}

fn set_auto_hide_on_top(app: &AppHandle, on_top: bool) {
    let settings_open = app.get_webview_window("settings").is_some();
    let effective = on_top && !settings_open;
    let Some(win) = app.get_webview_window("main") else {
        return;
    };

    #[cfg(target_os = "macos")]
    {
        let win_clone = win.clone();
        let _ = app.run_on_main_thread(move || {
            let _ = win_clone.set_always_on_top(effective);
            if effective {
                use objc2_app_kit::NSWindow;
                if let Ok(ptr) = win_clone.ns_window() {
                    let ns_win = unsafe { &*(ptr as *const NSWindow) };
                    ns_win.orderFrontRegardless();
                }
            }
        });
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = win.set_always_on_top(effective);
    }
}

#[tauri::command]
pub fn set_dock_ignore_cursor(app: AppHandle, ignore: bool) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_ignore_cursor_events(ignore);
    }
    if ignore {
        let is_auto_hidden = app
            .try_state::<DockRuntimeState>()
            .and_then(|s| s.auto_hide.lock().ok().map(|g| g.enabled && g.is_hidden))
            .unwrap_or(false);
        if is_auto_hidden {
            set_auto_hide_on_top(&app, false);
        }
    }
}

#[tauri::command]
pub fn check_accessibility_permission() -> bool {
    crate::window_reserve::is_accessibility_trusted()
}

#[tauri::command]
pub fn request_accessibility_permission() -> bool {
    crate::window_reserve::request_accessibility_permission()
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn set_reserve_screen_area(
    app: AppHandle,
    enabled: bool,
    position_mode: String,
    always_on_top: bool,
    gap: Option<f64>,
    pad_top: Option<f64>,
    pad_bottom: Option<f64>,
    pad_left: Option<f64>,
    pad_right: Option<f64>,
) {
    let active = enabled && always_on_top && position_mode != "floating";
    let (work_x, work_y, work_w, work_h, win_x, win_y, win_w, win_h) = app
        .get_webview_window("main")
        .map(|win| {
            let s = win.scale_factor().unwrap_or(1.0);
            let pos = win
                .outer_position()
                .map(|p| (p.x as f64 / s, p.y as f64 / s))
                .unwrap_or((0.0, 0.0));
            let size = win
                .outer_size()
                .map(|sz| (sz.width as f64 / s, sz.height as f64 / s))
                .unwrap_or((0.0, 0.0));
            let wa = win
                .current_monitor()
                .ok()
                .flatten()
                .or_else(|| win.primary_monitor().ok().flatten())
                .map(|m| {
                    let ms = m.scale_factor();
                    let w = m.work_area();
                    (
                        w.position.x as f64 / ms,
                        w.position.y as f64 / ms,
                        w.size.width as f64 / ms,
                        w.size.height as f64 / ms,
                    )
                })
                .unwrap_or((0.0, 0.0, 1440.0, 900.0));
            (wa.0, wa.1, wa.2, wa.3, pos.0, pos.1, size.0, size.1)
        })
        .unwrap_or((0.0, 0.0, 1440.0, 900.0, 0.0, 0.0, 0.0, 0.0));

    crate::window_reserve::update_reserve_state(
        &app,
        crate::window_reserve::ReserveParams {
            enabled: active,
            position_mode,
            gap: gap.unwrap_or(8.0),
            pad_top: pad_top.unwrap_or(0.0),
            pad_bottom: pad_bottom.unwrap_or(0.0),
            pad_left: pad_left.unwrap_or(0.0),
            pad_right: pad_right.unwrap_or(0.0),
            work_x,
            work_y,
            work_w,
            work_h,
            win_x,
            win_y,
            win_w,
            win_h,
        },
    );
}

fn ensure_auto_hide_poller(app: AppHandle) {
    if AUTO_HIDE_THREAD_ACTIVE.swap(true, Ordering::SeqCst) {
        return;
    }

    std::thread::spawn(move || {
        let mut hidden = false;
        let mut outside_since: Option<std::time::Instant> = None;

        loop {
            std::thread::sleep(std::time::Duration::from_millis(60));

            let cfg = match app.try_state::<DockRuntimeState>() {
                Some(state) => match state.auto_hide.lock() {
                    Ok(g) => g.clone(),
                    Err(_) => continue,
                },
                None => break,
            };

            if !cfg.enabled || cfg.position_mode == "floating" {
                if hidden {
                    if let Some(win) = app.get_webview_window("main") {
                        let _ = win.set_ignore_cursor_events(false);
                    }
                    if app.get_webview_window("settings").is_none() {
                        restore_main_always_on_top(&app);
                    }
                    let _ = app.emit("auto-hide-state", AutoHideStateEvent { hidden: false });
                }
                break;
            }

            if cfg.hold_visible || app.get_webview_window("settings").is_some() {
                outside_since = None;
                if hidden {
                    hidden = false;
                    if let Some(state) = app.try_state::<DockRuntimeState>() {
                        if let Ok(mut g) = state.auto_hide.lock() {
                            g.is_hidden = false;
                        }
                    }
                    if let Some(win) = app.get_webview_window("main") {
                        let _ = win.set_ignore_cursor_events(false);
                    }
                    set_auto_hide_on_top(&app, true);
                    let _ = app.emit("auto-hide-state", AutoHideStateEvent { hidden: false });
                }
                continue;
            }

            let Some(win) = app.get_webview_window("main") else {
                continue;
            };
            let Ok(cursor) = app.cursor_position() else {
                continue;
            };
            let scale = win.scale_factor().unwrap_or(1.0);
            let cx = cursor.x / scale;
            let cy = cursor.y / scale;

            let mon_right = cfg.mon_x + cfg.mon_w;
            let mon_bottom = cfg.mon_y + cfg.mon_h;
            let edge_trigger = 10.0;
            let pad_along = 24.0;
            let pad_cross = 14.0;

            let (in_edge, in_visible) = match cfg.position_mode.as_str() {
                "top" => (
                    cy >= cfg.mon_y - 4.0
                        && cy <= cfg.mon_y + edge_trigger
                        && cx >= cfg.win_x - pad_along
                        && cx <= cfg.win_x + cfg.win_w + pad_along,
                    cy >= cfg.mon_y - 4.0
                        && cy <= cfg.win_y + cfg.win_h + pad_cross
                        && cx >= cfg.win_x - pad_along
                        && cx <= cfg.win_x + cfg.win_w + pad_along,
                ),
                "left" => (
                    cx >= cfg.mon_x - 4.0
                        && cx <= cfg.mon_x + edge_trigger
                        && cy >= cfg.win_y - pad_along
                        && cy <= cfg.win_y + cfg.win_h + pad_along,
                    cx >= cfg.mon_x - 4.0
                        && cx <= cfg.win_x + cfg.win_w + pad_cross
                        && cy >= cfg.win_y - pad_along
                        && cy <= cfg.win_y + cfg.win_h + pad_along,
                ),
                "right" => (
                    cx <= mon_right + 4.0
                        && cx >= mon_right - edge_trigger
                        && cy >= cfg.win_y - pad_along
                        && cy <= cfg.win_y + cfg.win_h + pad_along,
                    cx <= mon_right + 4.0
                        && cx >= cfg.win_x - pad_cross
                        && cy >= cfg.win_y - pad_along
                        && cy <= cfg.win_y + cfg.win_h + pad_along,
                ),
                _ => (
                    // bottom
                    cy <= mon_bottom + 4.0
                        && cy >= mon_bottom - edge_trigger
                        && cx >= cfg.win_x - pad_along
                        && cx <= cfg.win_x + cfg.win_w + pad_along,
                    cy <= mon_bottom + 4.0
                        && cy >= cfg.win_y - pad_cross
                        && cx >= cfg.win_x - pad_along
                        && cx <= cfg.win_x + cfg.win_w + pad_along,
                ),
            };

            if hidden {
                if in_edge {
                    hidden = false;
                    outside_since = None;
                    if let Some(state) = app.try_state::<DockRuntimeState>() {
                        if let Ok(mut g) = state.auto_hide.lock() {
                            g.is_hidden = false;
                        }
                    }
                    let _ = win.set_ignore_cursor_events(false);
                    set_auto_hide_on_top(&app, true);
                    let _ = app.emit("auto-hide-state", AutoHideStateEvent { hidden: false });
                }
            } else if in_visible {
                outside_since = None;
            } else {
                match outside_since {
                    None => {
                        outside_since = Some(std::time::Instant::now());
                    }
                    Some(since) if since.elapsed() >= std::time::Duration::from_millis(260) => {
                        hidden = true;
                        outside_since = None;
                        if let Some(state) = app.try_state::<DockRuntimeState>() {
                            if let Ok(mut g) = state.auto_hide.lock() {
                                g.is_hidden = true;
                            }
                        }
                        let _ = app.emit("auto-hide-state", AutoHideStateEvent { hidden: true });
                    }
                    _ => {}
                }
            }
        }

        AUTO_HIDE_THREAD_ACTIVE.store(false, Ordering::SeqCst);
    });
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

fn apply_macos_window_theme(app: &AppHandle, win: &tauri::WebviewWindow, light: bool) {
    #[cfg(target_os = "macos")]
    {
        let win_clone = win.clone();
        let _ = app.run_on_main_thread(move || {
            use objc2_app_kit::{
                NSAppearance, NSAppearanceCustomization, NSAppearanceNameAqua,
                NSAppearanceNameDarkAqua, NSColor, NSWindow,
            };
            if let Ok(ptr) = win_clone.ns_window() {
                let ns_win = unsafe { &*(ptr as *const NSWindow) };
                if light {
                    let aqua = unsafe { NSAppearance::appearanceNamed(NSAppearanceNameAqua) };
                    ns_win.setAppearance(aqua.as_deref());
                    let bg = NSColor::colorWithSRGBRed_green_blue_alpha(0.96, 0.965, 0.975, 1.0);
                    ns_win.setBackgroundColor(Some(&bg));
                } else {
                    let dark = unsafe { NSAppearance::appearanceNamed(NSAppearanceNameDarkAqua) };
                    ns_win.setAppearance(dark.as_deref());
                    let bg = NSColor::colorWithSRGBRed_green_blue_alpha(0.094, 0.094, 0.106, 1.0);
                    ns_win.setBackgroundColor(Some(&bg));
                }
            }
        });
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, win, light);
    }
}

fn apply_macos_dark_appearance(app: &AppHandle, win: &tauri::WebviewWindow) {
    apply_macos_window_theme(app, win, false);
}

#[tauri::command]
pub fn set_settings_window_theme(app: AppHandle, theme: String) {
    if let Some(win) = app.get_webview_window("settings") {
        let light = theme == "light";
        let _ = win.set_theme(Some(if light {
            tauri::Theme::Light
        } else {
            tauri::Theme::Dark
        }));
        apply_macos_window_theme(&app, &win, light);
    }
}

fn set_main_always_on_top_temporarily(app: &AppHandle, enabled: bool) {
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.set_always_on_top(enabled);
    }
}

fn restore_main_always_on_top(app: &AppHandle) {
    let cfg = load_config_internal(app);
    set_main_always_on_top_temporarily(app, cfg.always_on_top);
}

#[tauri::command]
pub fn sync_main_always_on_top(app: AppHandle, always_on_top: bool) {
    let settings_open = app.get_webview_window("settings").is_some();
    set_main_always_on_top_temporarily(&app, if settings_open { false } else { always_on_top });
}

#[tauri::command]
pub async fn close_settings_window(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("settings") {
        let _ = win.destroy();
    }
    OPENING_SETTINGS.store(false, Ordering::SeqCst);
    restore_main_always_on_top(&app);
    Ok(())
}

#[tauri::command]
pub async fn open_settings_window(app: AppHandle) -> Result<(), String> {
    set_main_always_on_top_temporarily(&app, false);
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_ignore_cursor_events(false);
    }
    let _ = app.emit("auto-hide-state", AutoHideStateEvent { hidden: false });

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

    let cfg = load_config_internal(&app);
    let is_light = cfg.settings_theme == "light";
    let use_ko = match cfg.locale.as_str() {
        "ko" => true,
        "en" => false,
        _ => crate::is_korean_locale(),
    };
    let title = if use_ko {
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
    .theme(Some(if is_light {
        tauri::Theme::Light
    } else {
        tauri::Theme::Dark
    }))
    .inner_size(1180.0, 820.0)
    .min_inner_size(960.0, 680.0)
    .resizable(true)
    .center()
    .build();

    OPENING_SETTINGS.store(false, Ordering::SeqCst);
    let win = match build_res {
        Ok(w) => w,
        Err(e) => {
            restore_main_always_on_top(&app);
            return Err(e.to_string());
        }
    };

    let app_handle = app.clone();
    win.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            restore_main_always_on_top(&app_handle);
        }
    });

    apply_macos_window_theme(&app, &win, is_light);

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
    .inner_size(700.0, 600.0)
    .min_inner_size(600.0, 440.0)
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
    crate::window_reserve::cleanup_on_exit(&app);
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

pub fn start_cursor_passthrough_watcher(app: AppHandle) {
    std::thread::spawn(move || {
        let mut ignoring = false;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(35));
            let Some(win) = app.get_webview_window("main") else {
                continue;
            };
            if !win.is_visible().unwrap_or(true) {
                continue;
            }
            let st = match app.try_state::<DockRuntimeState>() {
                Some(state) => match state.cursor_passthrough.lock() {
                    Ok(g) => g.clone(),
                    Err(_) => continue,
                },
                None => continue,
            };

            // If a context menu / internal drag / free resize is active, always capture cursor
            if st.hold_capture {
                if ignoring {
                    ignoring = false;
                    let _ = win.set_ignore_cursor_events(false);
                }
                continue;
            }

            // Skip if auto-hide currently has the dock hidden (auto-hide poller manages ignore_cursor)
            let is_auto_hidden = app
                .try_state::<DockRuntimeState>()
                .and_then(|s| s.auto_hide.lock().ok().map(|g| g.enabled && g.is_hidden))
                .unwrap_or(false);
            if is_auto_hidden {
                ignoring = true;
                continue;
            }

            let Ok(cursor) = app.cursor_position() else {
                continue;
            };
            let scale = win.scale_factor().unwrap_or(1.0);
            let Ok(pos) = win.outer_position() else {
                continue;
            };
            let Ok(size) = win.outer_size() else {
                continue;
            };

            let cx = cursor.x / scale;
            let cy = cursor.y / scale;
            let wx = pos.x as f64 / scale;
            let wy = pos.y as f64 / scale;
            let ww = size.width as f64 / scale;
            let wh = size.height as f64 / scale;

            let vis_left = wx + st.pad_left - 4.0;
            let vis_right = wx + ww - st.pad_right + 4.0;
            let vis_top = wy + st.pad_top - 4.0;
            let vis_bottom = wy + wh - st.pad_bottom + 4.0;

            let inside_visible_dock =
                cx >= vis_left && cx <= vis_right && cy >= vis_top && cy <= vis_bottom;

            let should_ignore = !inside_visible_dock;
            if should_ignore != ignoring {
                ignoring = should_ignore;
                let _ = win.set_ignore_cursor_events(ignoring);
            }
        }
    });
}

#[tauri::command]
pub fn update_cursor_passthrough(
    app: AppHandle,
    pad_top: f64,
    pad_bottom: f64,
    pad_left: f64,
    pad_right: f64,
    hold_capture: bool,
) {
    if let Some(state) = app.try_state::<DockRuntimeState>() {
        if let Ok(mut guard) = state.cursor_passthrough.lock() {
            guard.pad_top = pad_top;
            guard.pad_bottom = pad_bottom;
            guard.pad_left = pad_left;
            guard.pad_right = pad_right;
            guard.hold_capture = hold_capture;
        }
    }
}

pub fn start_monitor_watcher(app: AppHandle) {
    std::thread::spawn(move || {
        let mut last_sig = String::new();
        loop {
            std::thread::sleep(std::time::Duration::from_millis(1000));
            let Some(win) = app.get_webview_window("main") else {
                continue;
            };
            let monitors = win.available_monitors().unwrap_or_default();
            let mut sig = String::new();
            for (idx, m) in monitors.iter().enumerate() {
                let id = make_monitor_id(m, idx);
                let mp = m.position();
                let ms = m.size();
                let wa = m.work_area();
                sig.push_str(&format!(
                    "{id}|{},{},{},{}|{},{},{},{};",
                    mp.x, mp.y, ms.width, ms.height, wa.position.x, wa.position.y, wa.size.width, wa.size.height
                ));
            }
            if !last_sig.is_empty() && sig != last_sig {
                let _ = app.emit("monitors-changed", ());
            }
            last_sig = sig;
        }
    });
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
    let monitor_work_area = |m: &tauri::Monitor| -> (f64, f64, f64, f64) {
        let s = m.scale_factor();
        let wa = m.work_area();
        (
            wa.position.x as f64 / s,
            wa.position.y as f64 / s,
            wa.size.width as f64 / s,
            wa.size.height as f64 / s,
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

    // Docked modes (top / bottom / left / right) anchor cleanly inside the work area
    // (above the macOS Dock / Windows taskbar, below the menu bar) on the selected monitor (or primary)
    let (mon_x, mon_y, mon_w, mon_h) = selected_monitor
        .as_ref()
        .map(monitor_rect)
        .unwrap_or((0.0, 0.0, 1440.0, 900.0));
    let (work_x, work_y, work_w, work_h) = selected_monitor
        .as_ref()
        .map(monitor_work_area)
        .unwrap_or((mon_x, mon_y, mon_w, mon_h));

    let clamped_w = width.min((work_w - edge_offset * 2.0).max(120.0));
    let clamped_h = height.min((work_h - edge_offset * 2.0).max(90.0));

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
            calc_axis(work_x, work_w, clamped_w, &alignment),
            work_y + edge_offset,
        ),
        "left" => (
            work_x + edge_offset,
            calc_axis(work_y, work_h, clamped_h, &alignment),
        ),
        "right" => (
            work_x + work_w - clamped_w - edge_offset,
            calc_axis(work_y, work_h, clamped_h, &alignment),
        ),
        _ => (
            calc_axis(work_x, work_w, clamped_w, &alignment),
            work_y + work_h - clamped_h - edge_offset,
        ),
    };

    let _ = win.set_position(LogicalPosition::new(x, y));
    if let Some(state) = app.try_state::<DockRuntimeState>() {
        if let Ok(mut guard) = state.auto_hide.lock() {
            guard.position_mode = position_mode.clone();
            guard.mon_x = mon_x;
            guard.mon_y = mon_y;
            guard.mon_w = mon_w;
            guard.mon_h = mon_h;
            guard.win_x = x;
            guard.win_y = y;
            guard.win_w = clamped_w;
            guard.win_h = clamped_h;
        }
    }
    let cfg = load_config_internal(&app);
    let (pad_top, pad_bottom, pad_left, pad_right) = match position_mode.as_str() {
        "top" => (4.0, 38.0, 4.0, 4.0),
        "left" => (4.0, 4.0, 4.0, 124.0),
        "right" => (4.0, 4.0, 124.0, 4.0),
        _ => (38.0, 4.0, 4.0, 4.0),
    };
    crate::window_reserve::update_reserve_state(
        &app,
        crate::window_reserve::ReserveParams {
            enabled: cfg.reserve_screen_area && cfg.always_on_top,
            position_mode: position_mode.clone(),
            gap: cfg.reserve_gap,
            pad_top,
            pad_bottom,
            pad_left,
            pad_right,
            work_x,
            work_y,
            work_w,
            work_h,
            win_x: x,
            win_y: y,
            win_w: clamped_w,
            win_h: clamped_h,
        },
    );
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
    let monitor_work_area = |m: &tauri::Monitor| -> (f64, f64, f64, f64) {
        let s = m.scale_factor();
        let wa = m.work_area();
        (
            wa.position.x as f64 / s,
            wa.position.y as f64 / s,
            wa.size.width as f64 / s,
            wa.size.height as f64 / s,
        )
    };

    let selected = monitors
        .iter()
        .enumerate()
        .find(|(idx, m)| make_monitor_id(m, *idx) == target_monitor)
        .map(|(_, m)| m.clone())
        .or_else(|| win.primary_monitor().ok().flatten())
        .or_else(|| monitors.first().cloned());

    let (work_x, work_y, work_w, work_h) = selected
        .as_ref()
        .map(monitor_work_area)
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
            work_x + (work_w - clamped_w) / 2.0,
            work_y + (work_h - clamped_h) / 2.0,
        ),
        "top" => (
            calc_axis(work_x, work_w, clamped_w, &alignment),
            work_y + edge_offset,
        ),
        "left" => (
            work_x + edge_offset,
            calc_axis(work_y, work_h, clamped_h, &alignment),
        ),
        "right" => (
            work_x + work_w - clamped_w - edge_offset,
            calc_axis(work_y, work_h, clamped_h, &alignment),
        ),
        _ => (
            calc_axis(work_x, work_w, clamped_w, &alignment),
            work_y + work_h - clamped_h - edge_offset,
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
