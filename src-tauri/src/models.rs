use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DockAppItem {
    pub id: String,
    pub name: String,
    pub path: String,
    #[serde(default)]
    pub icon_cache_file: Option<String>,
    #[serde(default)]
    pub icon_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    pub id: String,
    pub name: String,
    pub is_primary: bool,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub release_name: String,
    pub body: String,
    pub html_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DockConfig {
    #[serde(default)]
    pub apps: Vec<DockAppItem>,
    #[serde(default = "default_position_mode")]
    pub position_mode: String, // "bottom" | "top" | "left" | "right" | "floating"
    #[serde(default)]
    pub target_monitor: Option<String>,
    #[serde(default = "default_floating_orientation")]
    pub floating_orientation: String, // "horizontal" | "vertical" | "free"
    #[serde(default)]
    pub floating_x: Option<f64>,
    #[serde(default)]
    pub floating_y: Option<f64>,
    #[serde(default = "default_floating_width")]
    pub floating_width: f64,
    #[serde(default = "default_floating_height")]
    pub floating_height: f64,
    #[serde(default = "default_edge_offset")]
    pub edge_offset: f64,
    #[serde(default = "default_icon_size")]
    pub icon_size: f64,
    #[serde(default = "default_icon_gap")]
    pub icon_gap: f64,
    #[serde(default = "default_dock_padding")]
    pub dock_padding: f64,
    #[serde(default = "default_alignment")]
    pub alignment: String, // "start" | "center" | "end"
    #[serde(default = "default_background_color")]
    pub background_color: String,
    #[serde(default = "default_background_opacity")]
    pub background_opacity: f64,
    #[serde(default = "default_true")]
    pub backdrop_blur: bool,
    #[serde(default = "default_border_color")]
    pub border_color: String,
    #[serde(default = "default_border_opacity")]
    pub border_opacity: f64,
    #[serde(default = "default_border_width")]
    pub border_width: f64,
    #[serde(default = "default_border_radius")]
    pub border_radius: f64,
    #[serde(default = "default_hover_border_color")]
    pub hover_border_color: String,
    #[serde(default = "default_hover_border_opacity")]
    pub hover_border_opacity: f64,
    #[serde(default = "default_hover_border_width")]
    pub hover_border_width: f64,
    #[serde(default = "default_true")]
    pub show_add_button: bool,
    #[serde(default = "default_true")]
    pub always_on_top: bool,
    #[serde(default)]
    pub reserve_screen_area: bool,
    #[serde(default = "default_reserve_gap")]
    pub reserve_gap: f64,
    #[serde(default)]
    pub auto_hide: bool,
    #[serde(default = "default_true")]
    pub auto_hide_motion_enabled: bool,
    #[serde(default = "default_auto_hide_motion")]
    pub auto_hide_motion: String, // "easing" | "mickey" | "spring" | "pop"
    #[serde(default = "default_auto_hide_duration_ms")]
    pub auto_hide_show_duration_ms: u32,
    #[serde(default = "default_auto_hide_duration_ms")]
    pub auto_hide_hide_duration_ms: u32,
    #[serde(default = "default_settings_theme")]
    pub settings_theme: String, // "dark" | "light"
    #[serde(default = "default_locale")]
    pub locale: String, // "system" | "ko" | "en"
    #[serde(default)]
    pub autostart: bool,
}

fn default_position_mode() -> String {
    "bottom".to_string()
}
fn default_floating_orientation() -> String {
    "horizontal".to_string()
}
fn default_edge_offset() -> f64 {
    14.0
}
fn default_icon_size() -> f64 {
    48.0
}
fn default_icon_gap() -> f64 {
    10.0
}
fn default_dock_padding() -> f64 {
    10.0
}
fn default_alignment() -> String {
    "center".to_string()
}
fn default_background_color() -> String {
    "#18181b".to_string()
}
fn default_background_opacity() -> f64 {
    0.78
}
fn default_border_color() -> String {
    "#ffffff".to_string()
}
fn default_border_opacity() -> f64 {
    0.22
}
fn default_border_width() -> f64 {
    1.0
}
fn default_border_radius() -> f64 {
    18.0
}
fn default_hover_border_color() -> String {
    "#38bdf8".to_string()
}
fn default_hover_border_opacity() -> f64 {
    1.0
}
fn default_hover_border_width() -> f64 {
    2.0
}
fn default_floating_width() -> f64 {
    280.0
}
fn default_floating_height() -> f64 {
    160.0
}
fn default_true() -> bool {
    true
}
fn default_reserve_gap() -> f64 {
    8.0
}
fn default_auto_hide_motion() -> String {
    "easing".to_string()
}
fn default_auto_hide_duration_ms() -> u32 {
    1000
}
fn default_settings_theme() -> String {
    "dark".to_string()
}
fn default_locale() -> String {
    "system".to_string()
}

impl Default for DockConfig {
    fn default() -> Self {
        Self {
            apps: Vec::new(),
            position_mode: default_position_mode(),
            target_monitor: None,
            floating_orientation: default_floating_orientation(),
            floating_x: None,
            floating_y: None,
            floating_width: default_floating_width(),
            floating_height: default_floating_height(),
            edge_offset: default_edge_offset(),
            icon_size: default_icon_size(),
            icon_gap: default_icon_gap(),
            dock_padding: default_dock_padding(),
            alignment: default_alignment(),
            background_color: default_background_color(),
            background_opacity: default_background_opacity(),
            backdrop_blur: true,
            border_color: default_border_color(),
            border_opacity: default_border_opacity(),
            border_width: default_border_width(),
            border_radius: default_border_radius(),
            hover_border_color: default_hover_border_color(),
            hover_border_opacity: default_hover_border_opacity(),
            hover_border_width: default_hover_border_width(),
            show_add_button: true,
            always_on_top: true,
            reserve_screen_area: false,
            reserve_gap: default_reserve_gap(),
            auto_hide: false,
            auto_hide_motion_enabled: true,
            auto_hide_motion: default_auto_hide_motion(),
            auto_hide_show_duration_ms: default_auto_hide_duration_ms(),
            auto_hide_hide_duration_ms: default_auto_hide_duration_ms(),
            settings_theme: default_settings_theme(),
            locale: default_locale(),
            autostart: false,
        }
    }
}
