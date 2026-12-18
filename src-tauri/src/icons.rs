use base64::{engine::general_purpose::STANDARD, Engine as _};
use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Manager};

pub fn icons_cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("icons");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn hash_string(input: &str) -> String {
    let mut hasher = DefaultHasher::new();
    input.hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

pub fn read_icon_data_url(app: &AppHandle, cache_file: &str) -> Option<String> {
    let dir = icons_cache_dir(app).ok()?;
    let full = dir.join(cache_file);
    let bytes = fs::read(&full).ok()?;
    let ext = full
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("png")
        .to_lowercase();
    let mime = match ext.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "svg" => "image/svg+xml",
        "webp" => "image/webp",
        _ => "image/png",
    };
    Some(format!("data:{};base64,{}", mime, STANDARD.encode(bytes)))
}

pub fn extract_and_cache_icon(app: &AppHandle, target_path: &str) -> Option<(String, String)> {
    let dir = icons_cache_dir(app).ok()?;
    #[cfg(target_os = "windows")]
    let file_name = format!("noarrow_{}.png", hash_string(target_path));
    #[cfg(not(target_os = "windows"))]
    let file_name = format!("{}.png", hash_string(target_path));
    let out_path = dir.join(&file_name);

    let extracted = extract_icon_platform(target_path, &out_path);
    if extracted && out_path.exists() {
        if let Some(data_url) = read_icon_data_url(app, &file_name) {
            return Some((file_name, data_url));
        }
    }
    None
}

pub fn cache_custom_icon(
    app: &AppHandle,
    app_id: &str,
    image_path: &str,
) -> Result<(String, String), String> {
    let dir = icons_cache_dir(app)?;
    let src = Path::new(image_path);
    if !src.exists() {
        return Err("선택한 이미지 파일이 존재하지 않습니다.".to_string());
    }

    let ext = src
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("png")
        .to_lowercase();

    let file_name = format!("custom_{}_{}.png", app_id, hash_string(image_path));
    let out_path = dir.join(&file_name);

    #[cfg(target_os = "macos")]
    {
        if ext == "icns" || ext == "tiff" || ext == "bmp" {
            let status = Command::new("sips")
                .args(["-s", "format", "png", "-z", "128", "128"])
                .arg(src)
                .arg("--out")
                .arg(&out_path)
                .status()
                .map_err(|e| e.to_string())?;
            if !status.success() {
                return Err("아이콘 변환에 실패했습니다.".to_string());
            }
            let data_url = read_icon_data_url(app, &file_name)
                .ok_or_else(|| "아이콘 읽기에 실패했습니다.".to_string())?;
            return Ok((file_name, data_url));
        }
    }

    let final_ext = match ext.as_str() {
        "jpg" | "jpeg" | "svg" | "webp" | "png" => ext,
        _ => "png".to_string(),
    };
    let final_name = format!("custom_{}_{}.{}", app_id, hash_string(image_path), final_ext);
    let final_path = dir.join(&final_name);
    fs::copy(src, &final_path).map_err(|e| e.to_string())?;
    let data_url = read_icon_data_url(app, &final_name)
        .ok_or_else(|| "아이콘 읽기에 실패했습니다.".to_string())?;
    Ok((final_name, data_url))
}

#[cfg(target_os = "macos")]
fn extract_icon_platform(target_path: &str, out_path: &Path) -> bool {
    let jxa = r#"
ObjC.import('AppKit');
ObjC.import('Foundation');

function run(argv) {
    var targetPath = argv[0];
    var outPath = argv[1];
    var ws = $.NSWorkspace.sharedWorkspace;
    var icon = ws.iconForFile($(targetPath));
    if (!icon || icon.isNil()) {
        return "FAIL";
    }
    var size = $.NSMakeSize(128, 128);
    icon.setSize(size);
    var rep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(
        null, 128, 128, 8, 4, true, false, $.NSCalibratedRGBColorSpace, 0, 0
    );
    rep.setSize(size);
    $.NSGraphicsContext.saveGraphicsState;
    var ctx = $.NSGraphicsContext.graphicsContextWithBitmapImageRep(rep);
    $.NSGraphicsContext.setCurrentContext(ctx);
    icon.drawInRectFromRectOperationFraction(
        $.NSMakeRect(0, 0, 128, 128),
        $.NSZeroRect,
        $.NSCompositingOperationSourceOver,
        1.0
    );
    ctx.flushGraphics;
    $.NSGraphicsContext.restoreGraphicsState;
    var pngData = rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $({}));
    if (!pngData || pngData.isNil()) {
        return "FAIL";
    }
    pngData.writeToFileAtomically($(outPath), true);
    return "OK";
}
"#;

    let output = Command::new("osascript")
        .args(["-l", "JavaScript", "-e", jxa, target_path])
        .arg(out_path)
        .output();

    if let Ok(out) = output {
        if out.status.success() && out_path.exists() {
            return true;
        }
    }
    false
}

#[cfg(target_os = "windows")]
fn extract_icon_platform(target_path: &str, out_path: &Path) -> bool {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let script = r##"
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Drawing
$target = $env:DOCKDO_TARGET
$outFile = $env:DOCKDO_OUT
if (-not $target -or -not $outFile) { exit 1 }

$resolved = $target
$iconIndex = 0
$ext = [System.IO.Path]::GetExtension($target).ToLower()

if ($ext -eq '.lnk') {
    $shell = New-Object -ComObject WScript.Shell
    $sc = $shell.CreateShortcut($target)
    if ($sc.IconLocation -and $sc.IconLocation -ne ',0') {
        $loc = $sc.IconLocation.Trim()
        $commaIdx = $loc.LastIndexOf(',')
        if ($commaIdx -ge 0) {
            $rawIconPath = $loc.Substring(0, $commaIdx).Trim().Trim('"')
            [void][int]::TryParse($loc.Substring($commaIdx + 1).Trim(), [ref]$iconIndex)
        } else {
            $rawIconPath = $loc.Trim('"')
        }
        $rawIconPath = [System.Environment]::ExpandEnvironmentVariables($rawIconPath)
        if ($rawIconPath -and (Test-Path -LiteralPath $rawIconPath)) {
            $resolved = $rawIconPath
        }
    }
    if ($resolved -eq $target -and $sc.TargetPath) {
        $tp = [System.Environment]::ExpandEnvironmentVariables($sc.TargetPath.Trim().Trim('"'))
        if ($tp -and (Test-Path -LiteralPath $tp)) {
            $resolved = $tp
        }
    }
} elseif ($ext -eq '.url') {
    $lines = Get-Content -LiteralPath $target
    foreach ($line in $lines) {
        if ($line -match '^IconFile=(.+)$') {
            $ic = [System.Environment]::ExpandEnvironmentVariables($matches[1].Trim().Trim('"'))
            if ($ic -and (Test-Path -LiteralPath $ic)) { $resolved = $ic }
        } elseif ($line -match '^IconIndex=(-?\d+)$') {
            $iconIndex = [int]$matches[1]
        }
    }
}

$saved = $false
$resolvedExt = [System.IO.Path]::GetExtension($resolved).ToLower()

if ($resolvedExt -eq '.ico' -and (Test-Path -LiteralPath $resolved)) {
    try {
        $ico = New-Object System.Drawing.Icon($resolved, 128, 128)
        $bmp = $ico.ToBitmap()
        $bmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png)
        $bmp.Dispose()
        $ico.Dispose()
        $saved = Test-Path -LiteralPath $outFile
    } catch {}
}

if (-not $saved) {
    try {
        Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
public struct SHFILEINFO_DOCKDO {
    public IntPtr hIcon;
    public int iIcon;
    public uint dwAttributes;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
    public string szDisplayName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 80)]
    public string szTypeName;
}

[ComImport]
[Guid("46EB5926-582E-4017-9FDF-E8998DAA0950")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IImageList_DockDo {
    int Add(IntPtr hbmImage, IntPtr hbmMask, ref int pi);
    int ReplaceIcon(int i, IntPtr hicon, ref int pi);
    int SetOverlayImage(int iImage, int iOverlay);
    int Replace(int i, IntPtr hbmImage, IntPtr hbmMask);
    int AddMasked(IntPtr hbmImage, int crMask, ref int pi);
    int Draw(IntPtr pimldp);
    int Remove(int i);
    int GetIcon(int i, int flags, out IntPtr picon);
}

public class DockDoIconNative {
    public const uint SHGFI_ICON = 0x000000100;
    public const uint SHGFI_LARGEICON = 0x000000000;
    public const uint SHGFI_SYSICONINDEX = 0x000004000;
    public const int SHIL_EXTRALARGE = 2;
    public const int ILD_TRANSPARENT = 0x00000001;

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern uint PrivateExtractIcons(
        string lpszFile, int nIconIndex, int cxIcon, int cyIcon,
        IntPtr[] phicon, uint[] piconid, uint nIcons, uint flags);

    [DllImport("user32.dll")]
    public static extern bool DestroyIcon(IntPtr hIcon);

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr SHGetFileInfo(
        string pszPath, uint dwFileAttributes, ref SHFILEINFO_DOCKDO psfi, uint cbFileInfo, uint uFlags);

    [DllImport("shell32.dll", EntryPoint = "#727")]
    public static extern int SHGetImageList(int iImageList, ref Guid riid, out IImageList_DockDo ppv);

    public static IntPtr GetCleanShellIcon(string path) {
        SHFILEINFO_DOCKDO shfi = new SHFILEINFO_DOCKDO();
        uint cb = (uint)Marshal.SizeOf(typeof(SHFILEINFO_DOCKDO));
        // Request system icon index WITHOUT SHGFI_LINKOVERLAY so shortcut arrows are never drawn
        IntPtr res = SHGetFileInfo(path, 0, ref shfi, cb, SHGFI_SYSICONINDEX);
        if (res != IntPtr.Zero) {
            try {
                Guid iid = new Guid("46EB5926-582E-4017-9FDF-E8998DAA0950");
                IImageList_DockDo imgList;
                if (SHGetImageList(SHIL_EXTRALARGE, ref iid, out imgList) == 0 && imgList != null) {
                    IntPtr hIcon;
                    if (imgList.GetIcon(shfi.iIcon, ILD_TRANSPARENT, out hIcon) == 0 && hIcon != IntPtr.Zero) {
                        Marshal.ReleaseComObject(imgList);
                        return hIcon;
                    }
                    Marshal.ReleaseComObject(imgList);
                }
            } catch {}
        }
        // Fallback: SHGFI_ICON without SHGFI_LINKOVERLAY (also omits shortcut arrow)
        SHFILEINFO_DOCKDO shfi2 = new SHFILEINFO_DOCKDO();
        if (SHGetFileInfo(path, 0, ref shfi2, cb, SHGFI_ICON | SHGFI_LARGEICON) != IntPtr.Zero && shfi2.hIcon != IntPtr.Zero) {
            return shfi2.hIcon;
        }
        return IntPtr.Zero;
    }
}
"@
        # 1. Try PrivateExtractIcons on resolved exe/dll/ico (never has shortcut overlay)
        if ($resolvedExt -ne '.lnk' -and $resolvedExt -ne '.url') {
            $handles = New-Object IntPtr[] 1
            $ids = New-Object uint32[] 1
            $count = [DockDoIconNative]::PrivateExtractIcons($resolved, $iconIndex, 128, 128, $handles, $ids, 1, 0)
            if ($count -gt 0 -and $handles[0] -ne [IntPtr]::Zero) {
                $ico = [System.Drawing.Icon]::FromHandle($handles[0])
                $bmp = $ico.ToBitmap()
                $bmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png)
                $bmp.Dispose()
                $ico.Dispose()
                [void][DockDoIconNative]::DestroyIcon($handles[0])
                $saved = Test-Path -LiteralPath $outFile
            }
        }

        # 2. Clean Shell icon via SHGetFileInfo/SHGetImageList without SHGFI_LINKOVERLAY
        if (-not $saved) {
            $hIcon = [DockDoIconNative]::GetCleanShellIcon($resolved)
            if ($hIcon -eq [IntPtr]::Zero -and $resolved -ne $target) {
                $hIcon = [DockDoIconNative]::GetCleanShellIcon($target)
            }
            if ($hIcon -ne [IntPtr]::Zero) {
                $ico = [System.Drawing.Icon]::FromHandle($hIcon)
                $bmp = $ico.ToBitmap()
                $bmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png)
                $bmp.Dispose()
                $ico.Dispose()
                [void][DockDoIconNative]::DestroyIcon($hIcon)
                $saved = Test-Path -LiteralPath $outFile
            }
        }
    } catch {}
}
"##;

    let output = Command::new("powershell")
        .creation_flags(CREATE_NO_WINDOW)
        .env("DOCKDO_TARGET", target_path)
        .env("DOCKDO_OUT", out_path.as_os_str())
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            script,
        ])
        .output();

    matches!(output, Ok(out) if out.status.success() && out_path.exists())
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn extract_icon_platform(_target_path: &str, _out_path: &Path) -> bool {
    false
}
