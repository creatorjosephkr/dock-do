use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

#[derive(Clone, Default)]
pub struct ReserveParams {
    pub enabled: bool,
    pub position_mode: String, // "bottom" | "top" | "left" | "right" | "floating"
    pub gap: f64,
    pub pad_top: f64,
    pub pad_bottom: f64,
    pub pad_left: f64,
    pub pad_right: f64,
    pub work_x: f64,
    pub work_y: f64,
    pub work_w: f64,
    pub work_h: f64,
    pub win_x: f64,
    pub win_y: f64,
    pub win_w: f64,
    pub win_h: f64,
}

static RESERVE_PARAMS: Mutex<Option<ReserveParams>> = Mutex::new(None);
static RESERVE_THREAD_RUNNING: AtomicBool = AtomicBool::new(false);

pub fn is_accessibility_trusted() -> bool {
    #[cfg(target_os = "macos")]
    {
        unsafe { macos_ax::AXIsProcessTrusted() }
    }
    #[cfg(not(target_os = "macos"))]
    {
        true
    }
}

pub fn request_accessibility_permission() -> bool {
    #[cfg(target_os = "macos")]
    {
        unsafe { macos_ax::request_permission_with_prompt() }
    }
    #[cfg(not(target_os = "macos"))]
    {
        true
    }
}

pub fn update_reserve_state(app: &AppHandle, params: ReserveParams) {
    let active = params.enabled && params.position_mode != "floating";

    if let Ok(mut guard) = RESERVE_PARAMS.lock() {
        *guard = Some(params.clone());
    }

    #[cfg(target_os = "windows")]
    {
        if active {
            windows_appbar::apply_appbar(app, &params);
        } else {
            windows_appbar::remove_appbar(app);
        }
    }

    #[cfg(target_os = "macos")]
    {
        if active {
            ensure_macos_ax_thread(app.clone());
        }
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (app, active);
    }
}

pub fn cleanup_on_exit(app: &AppHandle) {
    if let Ok(mut guard) = RESERVE_PARAMS.lock() {
        if let Some(ref mut p) = *guard {
            p.enabled = false;
        }
    }
    #[cfg(target_os = "windows")]
    {
        windows_appbar::remove_appbar(app);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
    }
}

#[cfg(target_os = "macos")]
fn ensure_macos_ax_thread(app: AppHandle) {
    if RESERVE_THREAD_RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }

    std::thread::spawn(move || {
        let my_pid = std::process::id() as i32;

        loop {
            std::thread::sleep(std::time::Duration::from_millis(220));

            let params = match RESERVE_PARAMS.lock() {
                Ok(g) => match g.clone() {
                    Some(p) => p,
                    None => break,
                },
                Err(_) => continue,
            };

            if !params.enabled || params.position_mode == "floating" {
                break;
            }

            if !unsafe { macos_ax::AXIsProcessTrusted() } {
                continue;
            }

            if app.get_webview_window("main").is_none() {
                break;
            }

            unsafe {
                macos_ax::nudge_overlapping_windows(&params, my_pid);
            }
        }

        RESERVE_THREAD_RUNNING.store(false, Ordering::SeqCst);
    });
}

#[cfg(target_os = "macos")]
#[allow(unsafe_op_in_unsafe_fn)]
mod macos_ax {
    use super::ReserveParams;
    use objc2::msg_send;
    use objc2_app_kit::{NSApplicationActivationPolicy, NSWorkspace};
    use std::ffi::{c_char, c_void, CString};

    type CFTypeRef = *const c_void;
    type CFStringRef = *const c_void;
    type CFBooleanRef = *const c_void;
    type CFArrayRef = *const c_void;
    type CFDictionaryRef = *const c_void;
    type CFAllocatorRef = *const c_void;
    type CFIndex = isize;
    type AXUIElementRef = *const c_void;
    type AXValueRef = *const c_void;
    type AXError = i32;
    type AXValueType = u32;

    const K_AX_ERROR_SUCCESS: AXError = 0;
    const K_AX_VALUE_CGPOINT_TYPE: AXValueType = 1;
    const K_AX_VALUE_CGSIZE_TYPE: AXValueType = 2;
    const K_CF_STRING_ENCODING_UTF8: u32 = 0x0800_0100;

    #[repr(C)]
    #[derive(Clone, Copy, Debug)]
    struct CGPoint {
        x: f64,
        y: f64,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Debug)]
    struct CGSize {
        width: f64,
        height: f64,
    }

    #[link(name = "ApplicationServices", kind = "framework")]
    unsafe extern "C" {
        pub fn AXIsProcessTrusted() -> bool;
        fn AXIsProcessTrustedWithOptions(options: CFDictionaryRef) -> bool;
        fn AXUIElementCreateApplication(pid: i32) -> AXUIElementRef;
        fn AXUIElementCopyAttributeValue(
            element: AXUIElementRef,
            attribute: CFStringRef,
            value: *mut CFTypeRef,
        ) -> AXError;
        fn AXUIElementSetAttributeValue(
            element: AXUIElementRef,
            attribute: CFStringRef,
            value: CFTypeRef,
        ) -> AXError;
        fn AXValueGetValue(value: AXValueRef, the_type: AXValueType, value_ptr: *mut c_void)
            -> bool;
        fn AXValueCreate(the_type: AXValueType, value_ptr: *const c_void) -> AXValueRef;
        static kAXTrustedCheckOptionPrompt: CFStringRef;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CFRelease(cf: CFTypeRef);
        fn CFStringCreateWithCString(
            alloc: CFAllocatorRef,
            c_str: *const c_char,
            encoding: u32,
        ) -> CFStringRef;
        fn CFBooleanGetValue(boolean: CFBooleanRef) -> bool;
        fn CFArrayGetCount(the_array: CFArrayRef) -> CFIndex;
        fn CFArrayGetValueAtIndex(the_array: CFArrayRef, idx: CFIndex) -> CFTypeRef;
        fn CFDictionaryCreate(
            allocator: CFAllocatorRef,
            keys: *const CFTypeRef,
            values: *const CFTypeRef,
            num_values: CFIndex,
            key_callbacks: *const c_void,
            value_callbacks: *const c_void,
        ) -> CFDictionaryRef;
        static kCFBooleanTrue: CFBooleanRef;
        static kCFTypeDictionaryKeyCallBacks: c_void;
        static kCFTypeDictionaryValueCallBacks: c_void;
    }

    unsafe fn cf_str(s: &str) -> CFStringRef {
        let c = CString::new(s).unwrap();
        CFStringCreateWithCString(std::ptr::null(), c.as_ptr(), K_CF_STRING_ENCODING_UTF8)
    }

    pub unsafe fn request_permission_with_prompt() -> bool {
        let key = kAXTrustedCheckOptionPrompt as CFTypeRef;
        let val = kCFBooleanTrue as CFTypeRef;
        let dict = CFDictionaryCreate(
            std::ptr::null(),
            &key,
            &val,
            1,
            &kCFTypeDictionaryKeyCallBacks,
            &kCFTypeDictionaryValueCallBacks,
        );
        if dict.is_null() {
            return AXIsProcessTrusted();
        }
        let trusted = AXIsProcessTrustedWithOptions(dict);
        CFRelease(dict);
        trusted
    }

    unsafe fn get_bool_attr(el: AXUIElementRef, attr: CFStringRef) -> bool {
        let mut val: CFTypeRef = std::ptr::null();
        if AXUIElementCopyAttributeValue(el, attr, &mut val) != K_AX_ERROR_SUCCESS || val.is_null()
        {
            return false;
        }
        let b = CFBooleanGetValue(val);
        CFRelease(val);
        b
    }

    unsafe fn get_point_attr(el: AXUIElementRef, attr: CFStringRef) -> Option<CGPoint> {
        let mut val: CFTypeRef = std::ptr::null();
        if AXUIElementCopyAttributeValue(el, attr, &mut val) != K_AX_ERROR_SUCCESS || val.is_null()
        {
            return None;
        }
        let mut pt = CGPoint { x: 0.0, y: 0.0 };
        let ok = AXValueGetValue(val, K_AX_VALUE_CGPOINT_TYPE, &mut pt as *mut _ as *mut c_void);
        CFRelease(val);
        if ok {
            Some(pt)
        } else {
            None
        }
    }

    unsafe fn get_size_attr(el: AXUIElementRef, attr: CFStringRef) -> Option<CGSize> {
        let mut val: CFTypeRef = std::ptr::null();
        if AXUIElementCopyAttributeValue(el, attr, &mut val) != K_AX_ERROR_SUCCESS || val.is_null()
        {
            return None;
        }
        let mut sz = CGSize {
            width: 0.0,
            height: 0.0,
        };
        let ok = AXValueGetValue(val, K_AX_VALUE_CGSIZE_TYPE, &mut sz as *mut _ as *mut c_void);
        CFRelease(val);
        if ok {
            Some(sz)
        } else {
            None
        }
    }

    unsafe fn set_point_attr(el: AXUIElementRef, attr: CFStringRef, pt: CGPoint) {
        let ax_val = AXValueCreate(K_AX_VALUE_CGPOINT_TYPE, &pt as *const _ as *const c_void);
        if !ax_val.is_null() {
            AXUIElementSetAttributeValue(el, attr, ax_val);
            CFRelease(ax_val);
        }
    }

    unsafe fn set_size_attr(el: AXUIElementRef, attr: CFStringRef, sz: CGSize) {
        let ax_val = AXValueCreate(K_AX_VALUE_CGSIZE_TYPE, &sz as *const _ as *const c_void);
        if !ax_val.is_null() {
            AXUIElementSetAttributeValue(el, attr, ax_val);
            CFRelease(ax_val);
        }
    }

    unsafe fn animate_window_rect(
        win: AXUIElementRef,
        attr_pos: CFStringRef,
        attr_size: CFStringRef,
        start_pos: CGPoint,
        start_size: CGSize,
        target_pos: CGPoint,
        target_size: CGSize,
    ) {
        let move_pos = (target_pos.x - start_pos.x).abs() > 1.0
            || (target_pos.y - start_pos.y).abs() > 1.0;
        let move_size = (target_size.width - start_size.width).abs() > 1.0
            || (target_size.height - start_size.height).abs() > 1.0;
        if !move_pos && !move_size {
            return;
        }

        let steps = 10;
        let step_delay = std::time::Duration::from_millis(16);
        for i in 1..=steps {
            let t = i as f64 / steps as f64;
            // Ease-out cubic
            let eased = 1.0 - (1.0 - t).powi(3);
            if move_pos {
                let p = CGPoint {
                    x: start_pos.x + (target_pos.x - start_pos.x) * eased,
                    y: start_pos.y + (target_pos.y - start_pos.y) * eased,
                };
                set_point_attr(win, attr_pos, p);
            }
            if move_size {
                let s = CGSize {
                    width: start_size.width + (target_size.width - start_size.width) * eased,
                    height: start_size.height + (target_size.height - start_size.height) * eased,
                };
                set_size_attr(win, attr_size, s);
            }
            if i < steps {
                std::thread::sleep(step_delay);
            }
        }
    }

    pub unsafe fn nudge_overlapping_windows(params: &ReserveParams, my_pid: i32) {
        let attr_windows = cf_str("AXWindows");
        let attr_pos = cf_str("AXPosition");
        let attr_size = cf_str("AXSize");
        let attr_minimized = cf_str("AXMinimized");
        let attr_fullscreen = cf_str("AXFullScreen");

        let work_x = params.work_x;
        let work_y = params.work_y;
        let work_right = params.work_x + params.work_w;
        let work_bottom = params.work_y + params.work_h;

        // Compute ACTUAL visible dock container bounds (excluding invisible tooltip padding)
        let dock_left = params.win_x + params.pad_left;
        let dock_right = params.win_x + (params.win_w - params.pad_right).max(params.pad_left + 1.0);
        let dock_top = params.win_y + params.pad_top;
        let dock_bottom = params.win_y + (params.win_h - params.pad_bottom).max(params.pad_top + 1.0);

        let gap = params.gap.max(0.0);

        let workspace = NSWorkspace::sharedWorkspace();
        let apps = workspace.runningApplications();

        for app in apps.iter() {
            let pid: i32 = msg_send![&*app, processIdentifier];
            if pid <= 0 || pid == my_pid {
                continue;
            }
            if app.activationPolicy() != NSApplicationActivationPolicy::Regular {
                continue;
            }

            let ax_app = AXUIElementCreateApplication(pid);
            if ax_app.is_null() {
                continue;
            }

            let mut win_arr_ref: CFTypeRef = std::ptr::null();
            let err = AXUIElementCopyAttributeValue(ax_app, attr_windows, &mut win_arr_ref);
            if err != K_AX_ERROR_SUCCESS || win_arr_ref.is_null() {
                CFRelease(ax_app);
                continue;
            }

            let count = CFArrayGetCount(win_arr_ref);
            for i in 0..count {
                let win = CFArrayGetValueAtIndex(win_arr_ref, i);
                if win.is_null() {
                    continue;
                }
                if get_bool_attr(win, attr_minimized) || get_bool_attr(win, attr_fullscreen) {
                    continue;
                }
                let (Some(pos), Some(size)) = (
                    get_point_attr(win, attr_pos),
                    get_size_attr(win, attr_size),
                ) else {
                    continue;
                };

                if size.width < 80.0 || size.height < 60.0 {
                    continue;
                }

                // Check if window is on the same monitor as the dock
                let win_cx = pos.x + size.width * 0.5;
                let win_cy = pos.y + size.height * 0.5;
                let same_monitor = win_cx >= work_x - 20.0
                    && win_cx <= work_right + 20.0
                    && win_cy >= work_y - 20.0
                    && win_cy <= work_bottom + 20.0;
                if !same_monitor {
                    continue;
                }

                let w_right = pos.x + size.width;
                let w_bottom = pos.y + size.height;

                match params.position_mode.as_str() {
                    "top" => {
                        let min_y = dock_bottom + gap;
                        if pos.y < min_y - 2.0 && w_bottom > dock_top {
                            let new_h = if min_y + size.height > work_bottom + 2.0 {
                                (work_bottom - min_y).min(size.height).max(120.0)
                            } else {
                                size.height
                            };
                            animate_window_rect(
                                win,
                                attr_pos,
                                attr_size,
                                pos,
                                size,
                                CGPoint { x: pos.x, y: min_y },
                                CGSize {
                                    width: size.width,
                                    height: new_h,
                                },
                            );
                        }
                    }
                    "bottom" => {
                        let max_bottom = dock_top - gap;
                        if w_bottom > max_bottom + 2.0 && pos.y < dock_bottom {
                            let available_h = (max_bottom - work_y).max(120.0);
                            let target_h = size.height.min(available_h);
                            let new_y = (max_bottom - target_h).max(work_y).min(pos.y);
                            let new_h = if new_y + size.height > max_bottom + 2.0 {
                                (max_bottom - new_y).max(120.0)
                            } else {
                                size.height
                            };
                            animate_window_rect(
                                win,
                                attr_pos,
                                attr_size,
                                pos,
                                size,
                                CGPoint { x: pos.x, y: new_y },
                                CGSize {
                                    width: size.width,
                                    height: new_h,
                                },
                            );
                        }
                    }
                    "left" => {
                        let min_x = dock_right + gap;
                        if pos.x < min_x - 2.0 && w_right > dock_left {
                            let new_w = if min_x + size.width > work_right + 2.0 {
                                (work_right - min_x).min(size.width).max(200.0)
                            } else {
                                size.width
                            };
                            animate_window_rect(
                                win,
                                attr_pos,
                                attr_size,
                                pos,
                                size,
                                CGPoint { x: min_x, y: pos.y },
                                CGSize {
                                    width: new_w,
                                    height: size.height,
                                },
                            );
                        }
                    }
                    "right" => {
                        let max_right = dock_left - gap;
                        if w_right > max_right + 2.0 && pos.x < dock_right {
                            let available_w = (max_right - work_x).max(200.0);
                            let target_w = size.width.min(available_w);
                            let new_x = (max_right - target_w).max(work_x).min(pos.x);
                            let new_w = if new_x + size.width > max_right + 2.0 {
                                (max_right - new_x).max(200.0)
                            } else {
                                size.width
                            };
                            animate_window_rect(
                                win,
                                attr_pos,
                                attr_size,
                                pos,
                                size,
                                CGPoint { x: new_x, y: pos.y },
                                CGSize {
                                    width: new_w,
                                    height: size.height,
                                },
                            );
                        }
                    }
                    _ => {}
                }
            }

            CFRelease(win_arr_ref);
            CFRelease(ax_app);
        }

        CFRelease(attr_windows);
        CFRelease(attr_pos);
        CFRelease(attr_size);
        CFRelease(attr_minimized);
        CFRelease(attr_fullscreen);
    }
}

#[cfg(target_os = "windows")]
mod windows_appbar {
    use super::ReserveParams;
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicBool, Ordering};
    use tauri::{AppHandle, Manager};

    const ABM_NEW: u32 = 0x0000_0000;
    const ABM_REMOVE: u32 = 0x0000_0001;
    const ABM_QUERYPOS: u32 = 0x0000_0002;
    const ABM_SETPOS: u32 = 0x0000_0003;

    const ABE_LEFT: u32 = 0;
    const ABE_TOP: u32 = 1;
    const ABE_RIGHT: u32 = 2;
    const ABE_BOTTOM: u32 = 3;

    static REGISTERED: AtomicBool = AtomicBool::new(false);

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct RECT {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[repr(C)]
    struct APPBARDATA {
        cb_size: u32,
        h_wnd: *mut c_void,
        u_callback_message: u32,
        u_edge: u32,
        rc: RECT,
        l_param: isize,
    }

    #[link(name = "shell32")]
    unsafe extern "system" {
        fn SHAppBarMessage(dw_message: u32, p_data: *mut APPBARDATA) -> usize;
    }

    pub fn apply_appbar(app: &AppHandle, params: &ReserveParams) {
        let Some(win) = app.get_webview_window("main") else {
            return;
        };
        let Ok(hwnd) = win.hwnd() else {
            return;
        };
        let h_wnd = hwnd.0 as *mut c_void;
        let scale = win.scale_factor().unwrap_or(1.0);

        let edge = match params.position_mode.as_str() {
            "left" => ABE_LEFT,
            "top" => ABE_TOP,
            "right" => ABE_RIGHT,
            _ => ABE_BOTTOM,
        };

        let vis_x = params.win_x + params.pad_left;
        let vis_y = params.win_y + params.pad_top;
        let vis_w = (params.win_w - params.pad_left - params.pad_right).max(1.0);
        let vis_h = (params.win_h - params.pad_top - params.pad_bottom).max(1.0);
        let gap = params.gap.max(0.0);

        let mut abd = APPBARDATA {
            cb_size: std::mem::size_of::<APPBARDATA>() as u32,
            h_wnd,
            u_callback_message: 0,
            u_edge: edge,
            rc: RECT {
                left: ((vis_x - gap) * scale).round() as i32,
                top: ((vis_y - gap) * scale).round() as i32,
                right: ((vis_x + vis_w + gap) * scale).round() as i32,
                bottom: ((vis_y + vis_h + gap) * scale).round() as i32,
            },
            l_param: 0,
        };

        unsafe {
            if !REGISTERED.load(Ordering::SeqCst) {
                SHAppBarMessage(ABM_NEW, &mut abd);
                REGISTERED.store(true, Ordering::SeqCst);
            }
            SHAppBarMessage(ABM_QUERYPOS, &mut abd);
            match edge {
                ABE_LEFT => abd.rc.right = abd.rc.left + ((vis_w + gap) * scale).round() as i32,
                ABE_RIGHT => abd.rc.left = abd.rc.right - ((vis_w + gap) * scale).round() as i32,
                ABE_TOP => abd.rc.bottom = abd.rc.top + ((vis_h + gap) * scale).round() as i32,
                _ => abd.rc.top = abd.rc.bottom - ((vis_h + gap) * scale).round() as i32,
            }
            SHAppBarMessage(ABM_SETPOS, &mut abd);
        }
    }

    pub fn remove_appbar(app: &AppHandle) {
        if !REGISTERED.swap(false, Ordering::SeqCst) {
            return;
        }
        let Some(win) = app.get_webview_window("main") else {
            return;
        };
        let Ok(hwnd) = win.hwnd() else {
            return;
        };
        let mut abd = APPBARDATA {
            cb_size: std::mem::size_of::<APPBARDATA>() as u32,
            h_wnd: hwnd.0 as *mut c_void,
            u_callback_message: 0,
            u_edge: 0,
            rc: RECT::default(),
            l_param: 0,
        };
        unsafe {
            SHAppBarMessage(ABM_REMOVE, &mut abd);
        }
    }
}
