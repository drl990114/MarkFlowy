use crate::{fc::exists, APP_DIR};
use etcetera::{choose_app_strategy, AppStrategy, AppStrategyArgs};
use serde_json::Value;
use std::{
    collections::{BTreeMap, HashMap},
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock, RwLock},
    time::Instant,
};
use tauri::{AppHandle, Manager, Theme};
use tauri_plugin_store::{Store, StoreBuilder};

pub(crate) mod ai_credentials;

macro_rules! pub_struct {
  ($name:ident {$($field:ident: $t:ty,)*}) => {
    #[derive(serde::Serialize, serde::Deserialize, Debug, Clone, PartialEq)]
    pub struct $name {
      $(pub $field: $t),*
    }
  }
}

macro_rules! merge_options {
    ($self:ident, $old:ident, $($field:ident),+) => {
        $(
            $self.$field = $old.$field.or($self.$field);
        )+
    }
}

pub_struct!(AppConf {
    theme: Option<String>,
    theme_mode: Option<String>,
    theme_accent_color: Option<String>,
    theme_use_personal_typography: Option<bool>,
    light_theme: Option<String>,
    dark_theme: Option<String>,
    language: Option<String>,
    auto_update: Option<bool>,
    update_check_interval: Option<String>,
    open_file_in_new_window: Option<bool>,
    error_reporting_enabled: Option<bool>,
    webview_zoom: Option<String>,
    pdf_browser_executable_path: Option<String>,
    copilot_provider: Option<String>,
    copilot_model: Option<String>,
    copilot_enabled: Option<bool>,
    ai_chat_send_shortcut: Option<String>,
    editor_full_width: Option<bool>,
    editor_width_mode: Option<String>,
    editor_fixed_width: Option<u32>,
    editor_enable_preview_tabs: Option<bool>,
    editor_typewriter_scroll: Option<bool>,
    editor_caret_animation: Option<bool>,
    editor_focus_mode: Option<bool>,
    editor_placeholder: Option<bool>,
    editor_link_edit_mode: Option<String>,
    editor_text_direction: Option<String>,
    editor_insert_date_format: Option<String>,
    editor_root_font_size: Option<u32>,
    editor_root_line_height: Option<String>,
    editor_first_line_indent: Option<bool>,
    editor_source_font_size: Option<u32>,
    editor_source_line_height: Option<String>,
    editor_code_font_size: Option<u32>,
    editor_code_line_height: Option<String>,
    editor_code_indent_style: Option<String>,
    editor_code_indent_size: Option<String>,
    editor_code_auto_close_brackets: Option<bool>,
    editor_code_whitespace: Option<String>,
    source_code_editor_line_wrap: Option<String>,
    source_code_editor_line_numbers: Option<String>,
    source_code_editor_highlight_active_line: Option<String>,
    embedded_code_editor_line_wrap: Option<String>,
    embedded_code_editor_line_numbers: Option<String>,
    embedded_code_editor_highlight_active_line: Option<String>,
    ai_connections: Option<BTreeMap<String, ai_credentials::CompatibleConnection>>,
    ai_credentials: Option<BTreeMap<String, ai_credentials::SealedCredentials>>,
    extensions_chatgpt_api_style: Option<String>,
    extensions_chatgpt_apibase: Option<String>,
    extensions_chatgpt_apikey: Option<String>,
    extensions_chatgpt_models: Option<String>,
    extensions_chatgpt_request_headers: Option<HashMap<String, String>>,
    extensions_deepseek_apibase: Option<String>,
    extensions_deepseek_apikey: Option<String>,
    extensions_deepseek_models: Option<String>,
    extensions_deepseek_request_headers: Option<HashMap<String, String>>,
    extensions_ollama_apibase: Option<String>,
    extensions_ollama_models: Option<String>,
    extensions_ollama_request_headers: Option<HashMap<String, String>>,
    extensions_google_apibase: Option<String>,
    extensions_google_models: Option<String>,
    extensions_google_apikey: Option<String>,
    extensions_google_request_headers: Option<HashMap<String, String>>,
    autosave: Option<bool>,
    local_history_enabled: Option<bool>,
    autosave_interval: Option<u32>,
    editor_root_font_family: Option<String>,
    editor_code_font_family: Option<String>,
    wysiwyg_editor_codemirror_line_wrap: Option<bool>,
    wysiwyg_editor_live_preview_block_behavior: Option<String>,
    wysiwyg_editor_spellcheck: Option<bool>,
    source_code_editor_spellcheck: Option<bool>,
    md_editor_default_mode: Option<String>,
    file_exclude_patterns: Option<String>,
    when_paste_image: Option<String>,
    paste_image_save_absolute_path: Option<String>,
    paste_image_save_relative_path: Option<String>,
    paste_image_save_relative_path_rule: Option<String>,
    when_upload_image: Option<String>,
    upload_image_save_absolute_path: Option<String>,
    upload_image_save_relative_path: Option<String>,
    upload_image_save_relative_path_rule: Option<String>,
    dialog_preferences: Option<HashMap<String, String>>,
});

pub const APP_CONF_PATH: &str = "markflowy.conf.json";
pub const APP_FILE_EXCLUDE_PATTERNS_PATH: &str = "markflowy-ignore";
pub const DEFAULT_EXCLUDE_PATTERNS: &str = ".DS_Store\n.git\nThumbs.db\n.svn\n.hg\n";
pub const STORE_KEY: &str = "app_config_v3";
const DEFAULT_EDITOR_WIDTH: u32 = 760;
pub const STARTUP_APPEARANCE_PATH: &str = "startup_appearance_v1.json";
pub const STARTUP_APPEARANCE_SCHEMA_VERSION: u32 = 1;

static APP_CONF_CACHE: OnceLock<RwLock<AppConf>> = OnceLock::new();
static STARTUP_APPEARANCE_CACHE: OnceLock<RwLock<Option<StartupAppearance>>> = OnceLock::new();
static CONFIG_STORE_WRITE_LOCK: Mutex<()> = Mutex::new(());
static STARTUP_APPEARANCE_WRITE_LOCK: Mutex<()> = Mutex::new(());
lazy_static::lazy_static! {
    // Tokio's mutex queues waiters in FIFO order. Acquire it before dispatching
    // to the blocking pool so rapid renderer saves cannot complete out of order.
    static ref CONFIG_COMMAND_WRITE_QUEUE: tokio::sync::Mutex<()> = tokio::sync::Mutex::new(());
    static ref STARTUP_APPEARANCE_COMMAND_WRITE_QUEUE: tokio::sync::Mutex<()> = tokio::sync::Mutex::new(());
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ThemePreference {
    Light,
    Dark,
    System,
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ResolvedThemeMode {
    Light,
    Dark,
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StartupPalette {
    pub surface_app: String,
    pub surface_panel: String,
    pub surface_toolbar: String,
    pub foreground: String,
    pub muted_foreground: String,
    pub border: String,
    pub accent: String,
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StartupAppearance {
    pub schema_version: u32,
    pub theme_id: String,
    pub preference: ThemePreference,
    pub resolved_mode: ResolvedThemeMode,
    pub palette: StartupPalette,
}

impl ThemePreference {
    fn from_config(value: Option<&str>) -> Self {
        match value {
            Some("dark") => Self::Dark,
            Some("system") => Self::System,
            _ => Self::Light,
        }
    }

    pub fn native_window_theme(self) -> Option<Theme> {
        match self {
            Self::Dark => Some(Theme::Dark),
            Self::Light => Some(Theme::Light),
            Self::System => None,
        }
    }
}

impl StartupPalette {
    fn fallback(mode: ResolvedThemeMode) -> Self {
        match mode {
            ResolvedThemeMode::Dark => Self {
                surface_app: "#131313".into(),
                surface_panel: "#1E1D1E".into(),
                surface_toolbar: "#323232".into(),
                foreground: "#CACCCA".into(),
                muted_foreground: "#9E9E9E".into(),
                border: "#404040".into(),
                accent: "#3794FF".into(),
            },
            ResolvedThemeMode::Light => Self {
                surface_app: "#FFFFFF".into(),
                surface_panel: "#F9F9F9".into(),
                surface_toolbar: "#FEFEFE".into(),
                foreground: "#000000".into(),
                muted_foreground: "#505050".into(),
                border: "#D2D2D2".into(),
                accent: "#1F6AE2".into(),
            },
        }
    }

    fn validate(&self) -> Result<(), String> {
        if !matches!(
            parse_hex_color(&self.surface_app),
            Some(tauri::webview::Color(_, _, _, 255))
        ) {
            return Err("appearance palette surfaceApp must be an opaque safe hex color".into());
        }

        for (name, color) in [
            ("surfacePanel", &self.surface_panel),
            ("surfaceToolbar", &self.surface_toolbar),
            ("foreground", &self.foreground),
            ("mutedForeground", &self.muted_foreground),
            ("border", &self.border),
            ("accent", &self.accent),
        ] {
            if parse_hex_color(color).is_none() {
                return Err(format!(
                    "appearance palette {name} must be a safe hex color"
                ));
            }
        }

        Ok(())
    }

    pub fn surface_color(&self) -> tauri::webview::Color {
        parse_hex_color(&self.surface_app).unwrap_or(tauri::webview::Color(255, 255, 255, 255))
    }
}

impl StartupAppearance {
    fn fallback_from_conf(conf: &AppConf) -> Self {
        let preference = ThemePreference::from_config(conf.theme_mode.as_deref());
        let resolved_mode = match preference {
            ThemePreference::Dark => ResolvedThemeMode::Dark,
            ThemePreference::Light => ResolvedThemeMode::Light,
            ThemePreference::System => match AppConf::system_theme() {
                Theme::Dark => ResolvedThemeMode::Dark,
                _ => ResolvedThemeMode::Light,
            },
        };
        let theme_id = conf.theme_id_for_mode(resolved_mode);

        Self {
            schema_version: STARTUP_APPEARANCE_SCHEMA_VERSION,
            theme_id,
            preference,
            resolved_mode,
            palette: StartupPalette::fallback(resolved_mode),
        }
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.schema_version != STARTUP_APPEARANCE_SCHEMA_VERSION {
            return Err(format!(
                "unsupported startup appearance schema version {}",
                self.schema_version
            ));
        }
        if self.theme_id.trim().is_empty()
            || self.theme_id.trim() != self.theme_id
            || self.theme_id.chars().count() > 128
            || self.theme_id.chars().any(char::is_control)
        {
            return Err("appearance themeId is invalid".to_string());
        }

        self.palette.validate()
    }

    fn resolve_system_mode(mut self, current_mode: ResolvedThemeMode) -> Self {
        if self.preference != ThemePreference::System || self.resolved_mode == current_mode {
            return self;
        }

        self.resolved_mode = current_mode;
        self.theme_id = match current_mode {
            ResolvedThemeMode::Dark => "MarkFlowy Dark",
            ResolvedThemeMode::Light => "MarkFlowy Light",
        }
        .to_string();
        self.palette = StartupPalette::fallback(current_mode);
        self
    }

    fn matches_conf_identity(&self, conf: &AppConf) -> bool {
        let preference = ThemePreference::from_config(conf.theme_mode.as_deref());
        if self.preference != preference {
            return false;
        }

        let resolved_mode = match preference {
            ThemePreference::Dark => ResolvedThemeMode::Dark,
            ThemePreference::Light => ResolvedThemeMode::Light,
            ThemePreference::System => current_resolved_system_mode(),
        };

        let accent_matches = normalized_theme_accent_override(conf)
            .map(|accent| self.palette.accent.eq_ignore_ascii_case(&accent))
            .unwrap_or(true);

        self.resolved_mode == resolved_mode
            && self.theme_id == conf.theme_id_for_mode(resolved_mode)
            && accent_matches
    }
}

fn normalized_theme_accent_override(conf: &AppConf) -> Option<String> {
    let color = conf.theme_accent_color.as_deref()?.trim();
    if color.eq_ignore_ascii_case("system") {
        return None;
    }
    let color = color.strip_prefix('#')?;
    if !color.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return None;
    }

    match color.len() {
        3 => {
            let mut expanded = String::with_capacity(7);
            expanded.push('#');
            for part in color.chars() {
                expanded.push(part);
                expanded.push(part);
            }
            Some(expanded.to_ascii_lowercase())
        }
        6 => Some(format!("#{color}").to_ascii_lowercase()),
        _ => None,
    }
}

fn parse_hex_color(value: &str) -> Option<tauri::webview::Color> {
    let value = value.strip_prefix('#')?;
    if !matches!(value.len(), 3 | 4 | 6 | 8) || !value.bytes().all(|byte| byte.is_ascii_hexdigit())
    {
        return None;
    }

    let parse_pair = |start: usize| u8::from_str_radix(&value[start..start + 2], 16).ok();
    let parse_nibble = |index: usize| {
        u8::from_str_radix(&value[index..index + 1], 16)
            .ok()
            .map(|part| part * 17)
    };

    match value.len() {
        3 => Some(tauri::webview::Color(
            parse_nibble(0)?,
            parse_nibble(1)?,
            parse_nibble(2)?,
            255,
        )),
        4 => Some(tauri::webview::Color(
            parse_nibble(0)?,
            parse_nibble(1)?,
            parse_nibble(2)?,
            parse_nibble(3)?,
        )),
        6 => Some(tauri::webview::Color(
            parse_pair(0)?,
            parse_pair(2)?,
            parse_pair(4)?,
            255,
        )),
        8 => Some(tauri::webview::Color(
            parse_pair(0)?,
            parse_pair(2)?,
            parse_pair(4)?,
            parse_pair(6)?,
        )),
        _ => None,
    }
}

fn create_store(app: &AppHandle) -> Result<std::sync::Arc<Store<tauri::Wry>>, String> {
    let store_path = "markflowy_store.bin";

    StoreBuilder::new(app.app_handle(), store_path)
        .build()
        .map_err(|e| format!("Failed to build store: {:?}", e))
}

fn save_store_value(store: &Store<tauri::Wry>, key: &str, value: Value) -> Result<bool, String> {
    let previous = store.get(key);
    if previous.as_ref() == Some(&value) {
        return Ok(false);
    }

    store.set(key.to_string(), value);
    if let Err(error) = store.save() {
        // StoreBuilder returns a shared in-process store for a path. Restore its
        // cache so a later successful write cannot accidentally flush a value
        // whose command already reported failure.
        if let Some(previous) = previous {
            store.set(key.to_string(), previous);
        } else {
            store.delete(key);
        }
        return Err(format!("Failed to save store value {key}: {error:?}"));
    }

    Ok(true)
}

fn startup_appearance_path() -> PathBuf {
    app_root().join(STARTUP_APPEARANCE_PATH)
}

fn read_startup_appearance_file(path: &Path) -> Option<StartupAppearance> {
    let appearance = serde_json::from_slice::<StartupAppearance>(&fs::read(path).ok()?).ok()?;
    appearance.validate().ok().map(|_| appearance)
}

fn write_startup_appearance_file(
    path: &Path,
    appearance: &StartupAppearance,
) -> Result<(), String> {
    let parent = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .ok_or_else(|| "Startup appearance path has no parent directory".to_string())?;
    fs::create_dir_all(parent)
        .map_err(|error| format!("Failed to create startup appearance directory: {error}"))?;

    let content = serde_json::to_vec(appearance)
        .map_err(|error| format!("Failed to serialize startup appearance: {error}"))?;
    let mut temp_file = tempfile::Builder::new()
        .prefix(".startup-appearance-")
        .tempfile_in(parent)
        .map_err(|error| format!("Failed to create startup appearance temp file: {error}"))?;
    temp_file
        .write_all(&content)
        .map_err(|error| format!("Failed to write startup appearance temp file: {error}"))?;
    temp_file
        .as_file_mut()
        .sync_all()
        .map_err(|error| format!("Failed to sync startup appearance temp file: {error}"))?;
    temp_file
        .persist(path)
        .map_err(|error| format!("Failed to persist startup appearance: {}", error.error))?;

    #[cfg(unix)]
    fs::File::open(parent)
        .and_then(|directory| directory.sync_all())
        .map_err(|error| format!("Failed to sync startup appearance directory: {error}"))?;

    Ok(())
}

fn startup_appearance_cache() -> &'static RwLock<Option<StartupAppearance>> {
    STARTUP_APPEARANCE_CACHE
        .get_or_init(|| RwLock::new(read_startup_appearance_file(&startup_appearance_path())))
}

fn read_existing_conf_from_store(store: &Store<tauri::Wry>) -> Option<AppConf> {
    serde_json::from_value::<AppConf>(store.get(STORE_KEY)?.clone()).ok()
}

fn startup_appearance_fallback(app: &AppHandle) -> StartupAppearance {
    let store = create_store(app).ok();
    let conf = store
        .as_deref()
        .and_then(read_existing_conf_from_store)
        .map(|conf| AppConf::new().merge_conf(conf))
        .unwrap_or_default();
    StartupAppearance::fallback_from_conf(&conf)
}

fn startup_theme_identity_changed(current: &AppConf, candidate: &AppConf) -> bool {
    current.theme != candidate.theme
        || current.theme_mode != candidate.theme_mode
        || current.theme_accent_color != candidate.theme_accent_color
        || current.light_theme != candidate.light_theme
        || current.dark_theme != candidate.dark_theme
}

fn remove_startup_appearance_file(path: &Path) -> Result<(), String> {
    match fs::remove_file(path) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => {
            return Err(format!(
                "Failed to invalidate startup appearance snapshot: {error}"
            ))
        }
    }

    #[cfg(unix)]
    if let Some(parent) = path.parent() {
        fs::File::open(parent)
            .and_then(|directory| directory.sync_all())
            .map_err(|error| format!("Failed to sync startup appearance directory: {error}"))?;
    }

    Ok(())
}

fn invalidate_startup_appearance_snapshot() -> Result<(), String> {
    remove_startup_appearance_file(&startup_appearance_path())?;
    *startup_appearance_cache()
        .write()
        .unwrap_or_else(|error| error.into_inner()) = None;
    Ok(())
}

fn persist_startup_appearance_snapshot(appearance: StartupAppearance) -> Result<(), String> {
    let cached_appearance = startup_appearance_cache()
        .read()
        .unwrap_or_else(|error| error.into_inner());
    if !startup_appearance_changed(cached_appearance.as_ref(), &appearance) {
        return Ok(());
    }
    drop(cached_appearance);

    write_startup_appearance_file(&startup_appearance_path(), &appearance)?;
    replace_cached_startup_appearance(appearance);
    Ok(())
}

fn current_resolved_system_mode() -> ResolvedThemeMode {
    match AppConf::system_theme() {
        Theme::Dark => ResolvedThemeMode::Dark,
        _ => ResolvedThemeMode::Light,
    }
}

fn replace_cached_conf(conf: AppConf) {
    if let Some(cache) = APP_CONF_CACHE.get() {
        *cache.write().unwrap_or_else(|error| error.into_inner()) = conf;
    }
}

fn replace_cached_startup_appearance(appearance: StartupAppearance) {
    *startup_appearance_cache()
        .write()
        .unwrap_or_else(|error| error.into_inner()) = Some(appearance);
}

fn startup_appearance_changed(
    current: Option<&StartupAppearance>,
    candidate: &StartupAppearance,
) -> bool {
    current != Some(candidate)
}

pub fn app_root() -> PathBuf {
    #[cfg(feature = "e2e")]
    {
        return crate::e2e::root().join("config");
    }
    #[cfg(not(feature = "e2e"))]
    app_root_default()
}

#[cfg(not(feature = "e2e"))]
fn app_root_default() -> PathBuf {
    let app_dir = APP_DIR.lock().unwrap();
    let base_dir = app_dir.get(&0).unwrap().clone();

    #[cfg(target_os = "macos")]
    {
        return base_dir;
    }

    #[cfg(not(target_os = "macos"))]
    {
        let legacy_path = base_dir.join(".markflowy");

        if exists(&legacy_path) {
            return legacy_path;
        }

        #[cfg(target_os = "windows")]
        {
            legacy_path
        }
        #[cfg(not(target_os = "windows"))]
        {
            match choose_app_strategy(AppStrategyArgs {
                top_level_domain: "com".to_string(),
                author: "drl990114".to_string(),
                app_name: "markflowy".to_string(),
            }) {
                Ok(strategy) => strategy.config_dir(),
                Err(_) => legacy_path,
            }
        }
    }
}

pub fn file_exclude_patterns_path() -> PathBuf {
    app_root().join(APP_FILE_EXCLUDE_PATTERNS_PATH)
}

fn read_file_exclude_patterns_from_path(path: &Path, fallback: Option<&str>) -> String {
    let fallback = fallback.unwrap_or(DEFAULT_EXCLUDE_PATTERNS).to_string();
    std::fs::read_to_string(path).unwrap_or(fallback)
}

fn read_file_exclude_patterns(fallback: Option<&str>) -> String {
    read_file_exclude_patterns_from_path(&file_exclude_patterns_path(), fallback)
}

fn write_file_exclude_patterns(patterns: &str) {
    let path = file_exclude_patterns_path();

    if let Some(parent) = path.parent() {
        if let Err(err) = std::fs::create_dir_all(parent) {
            eprintln!("Failed to create directory {:?}: {}", parent, err);
        }
    }

    if let Err(err) = std::fs::write(&path, patterns) {
        eprintln!(
            "Failed to write file exclude patterns to {:?}: {}",
            path, err
        );
    }
}

fn migrate_from_file(_app: &AppHandle) -> Option<AppConf> {
    let legacy_path = app_root().join(APP_CONF_PATH);
    if exists(&legacy_path) {
        match std::fs::read_to_string(&legacy_path) {
            Ok(content) => {
                if let Ok(conf) = serde_json::from_str::<AppConf>(&content) {
                    return Some(conf);
                }
            }
            Err(_) => {}
        }
    }
    None
}

impl AppConf {
    pub fn system_theme() -> Theme {
        match dark_light::detect() {
            dark_light::Mode::Dark => Theme::Dark,
            dark_light::Mode::Light | dark_light::Mode::Default => Theme::Light,
        }
    }

    pub fn system_theme_name() -> &'static str {
        match Self::system_theme() {
            Theme::Dark => "dark",
            Theme::Light => "light",
            _ => "light",
        }
    }

    pub fn new() -> Self {
        Self {
            theme: Some("light".to_string()),
            theme_mode: Some("light".to_string()),
            theme_accent_color: Some("system".to_string()),
            theme_use_personal_typography: Some(true),
            light_theme: Some("MarkFlowy Light".to_string()),
            dark_theme: Some("MarkFlowy Dark".to_string()),
            language: Some("en".to_string()),
            auto_update: Some(false),
            update_check_interval: Some("60".to_string()),
            open_file_in_new_window: Some(true),
            error_reporting_enabled: Some(false),
            webview_zoom: Some("1.0".to_string()),
            pdf_browser_executable_path: None,
            copilot_provider: Some("".to_string()),
            copilot_model: Some("".to_string()),
            copilot_enabled: Some(false),
            ai_chat_send_shortcut: Some("enter".to_string()),
            editor_full_width: Some(false),
            editor_width_mode: Some("fixed".to_string()),
            editor_fixed_width: Some(DEFAULT_EDITOR_WIDTH),
            editor_enable_preview_tabs: Some(true),
            editor_typewriter_scroll: Some(false),
            editor_caret_animation: Some(false),
            editor_focus_mode: Some(false),
            editor_placeholder: Some(true),
            editor_link_edit_mode: Some("popover".to_string()),
            editor_text_direction: Some("auto".to_string()),
            editor_insert_date_format: Some("YYYY-MM-DD".to_string()),
            editor_root_font_size: Some(16),
            editor_root_line_height: Some("1.7".to_string()),
            editor_first_line_indent: Some(false),
            editor_source_font_size: Some(15),
            editor_source_line_height: Some("1.6".to_string()),
            editor_code_font_size: None,
            editor_code_line_height: None,
            editor_code_indent_style: Some("spaces".to_string()),
            editor_code_indent_size: Some("default".to_string()),
            editor_code_auto_close_brackets: Some(true),
            editor_code_whitespace: Some("off".to_string()),
            source_code_editor_line_wrap: Some("default".to_string()),
            source_code_editor_line_numbers: Some("default".to_string()),
            source_code_editor_highlight_active_line: Some("default".to_string()),
            embedded_code_editor_line_wrap: Some("default".to_string()),
            embedded_code_editor_line_numbers: Some("default".to_string()),
            embedded_code_editor_highlight_active_line: Some("default".to_string()),
            md_editor_default_mode: Some("wysiwyg".to_string()),
            autosave: Some(false),
            local_history_enabled: Some(true),
            autosave_interval: Some(2000),
            editor_root_font_family: Some("System Default".to_string()),
            editor_code_font_family: Some("Default Monospace".to_string()),
            wysiwyg_editor_spellcheck: Some(false),
            source_code_editor_spellcheck: Some(false),
            wysiwyg_editor_codemirror_line_wrap: Some(true),
            wysiwyg_editor_live_preview_block_behavior: Some("auto".to_string()),
            file_exclude_patterns: Some(DEFAULT_EXCLUDE_PATTERNS.to_string()),
            ai_connections: Some(BTreeMap::new()),
            ai_credentials: Some(BTreeMap::new()),
            extensions_chatgpt_api_style: Some("responses".to_string()),
            extensions_chatgpt_apibase: Some("".to_string()),
            extensions_chatgpt_models: Some(String::new()),
            extensions_chatgpt_apikey: Some("".to_string()),
            extensions_chatgpt_request_headers: Some(HashMap::new()),
            extensions_deepseek_models: Some(String::new()),
            extensions_deepseek_apibase: Some("".to_string()),
            extensions_deepseek_apikey: Some("".to_string()),
            extensions_deepseek_request_headers: Some(HashMap::new()),
            extensions_ollama_models: Some(String::new()),
            extensions_ollama_apibase: Some("".to_string()),
            extensions_ollama_request_headers: Some(HashMap::new()),
            extensions_google_models: Some(String::new()),
            extensions_google_apibase: Some("".to_string()),
            extensions_google_apikey: Some("".to_string()),
            extensions_google_request_headers: Some(HashMap::new()),
            when_paste_image: Some("do_nothing".to_string()),
            paste_image_save_absolute_path: None,
            paste_image_save_relative_path: Some("assets/images".to_string()),
            paste_image_save_relative_path_rule: Some("${documentPath}/assets".to_string()),
            when_upload_image: Some("save_to_local_absolute".to_string()),
            upload_image_save_absolute_path: Some(
                app_root()
                    .join("assets/images")
                    .to_str()
                    .unwrap()
                    .to_string(),
            ),
            upload_image_save_relative_path: Some("assets/images".to_string()),
            upload_image_save_relative_path_rule: Some("${documentPath}/assets".to_string()),
            dialog_preferences: Some(HashMap::new()),
        }
    }

    pub fn file_path() -> PathBuf {
        app_root().join(APP_CONF_PATH)
    }

    pub fn with_file_exclude_patterns_from_file(mut self) -> Self {
        self.file_exclude_patterns = Some(read_file_exclude_patterns(
            self.file_exclude_patterns.as_deref(),
        ));
        self
    }

    pub fn write_file_exclude_patterns(&self) {
        if let Some(patterns) = self.file_exclude_patterns.as_deref() {
            write_file_exclude_patterns(patterns);
        }
    }

    pub fn read_from_store(app: &AppHandle) -> Result<Self, String> {
        let store = create_store(app)?;

        if let Some(value) = store.get(STORE_KEY) {
            match serde_json::from_value::<AppConf>(value.clone()) {
                Ok(conf) => Ok(conf),
                Err(e) => Err(format!("Failed to deserialize config: {}", e)),
            }
        } else {
            // Store 中没有配置，尝试从旧文件迁移
            if let Some(migrated_conf) = migrate_from_file(app) {
                // Never copy legacy secrets to a new file. The credential migration
                // runs on the blocking command worker and commits the encrypted copy.
                if ai_credentials::has_legacy(&migrated_conf) {
                    return Ok(migrated_conf);
                }
                // 将迁移的配置写入 Store
                let value = serde_json::to_value(&migrated_conf)
                    .map_err(|error| format!("Failed to serialize migrated config: {error}"))?;
                save_store_value(&store, STORE_KEY, value)?;
                let legacy_path = app_root().join(APP_CONF_PATH);
                if exists(&legacy_path) {
                    let _ = std::fs::remove_file(&legacy_path);
                }
                Ok(migrated_conf)
            } else {
                // Absence is not a migration and reads must remain side-effect
                // free. The first explicit save persists the merged defaults.
                Ok(Self::new())
            }
        }
    }

    pub fn write_to_store(self, app: &AppHandle) -> Result<Self, String> {
        let store = create_store(app)?;

        let migrating_file = !store.has(STORE_KEY)
            && migrate_from_file(app).is_some_and(|old| ai_credentials::has_legacy(&old));
        if migrating_file && ai_credentials::has_legacy(&self) {
            return Err("credentials".into());
        }
        let value = serde_json::to_value(&self)
            .map_err(|e| format!("Failed to serialize config: {}", e))?;

        save_store_value(&store, STORE_KEY, value)?;
        if migrating_file {
            let _ = fs::remove_file(Self::file_path());
        }
        Ok(self)
    }

    fn normalize_editor_width(&mut self) {
        // Old profiles used the active theme's width when Full width was off.
        // A fresh profile already carries the explicit fixed-width default.
        if !matches!(
            self.editor_width_mode.as_deref(),
            Some("fixed" | "theme" | "full")
        ) {
            let mode = if self.editor_full_width == Some(true) {
                "full"
            } else {
                "theme"
            };
            self.editor_width_mode = Some(mode.to_string());
        }
        self.editor_full_width = Some(self.editor_width_mode.as_deref() == Some("full"));
        self.editor_fixed_width = Some(
            self.editor_fixed_width
                .filter(|width| (480..=1600).contains(width))
                .unwrap_or(DEFAULT_EDITOR_WIDTH),
        );
    }

    /**
     * merge old config
     *
     * Generally used to be compatible with the original config when versions are different.
     */
    pub fn merge_conf(mut self, mut oldconf: AppConf) -> Self {
        oldconf.normalize_editor_width();
        // Legacy configurations stored their appearance in `theme`.
        if !matches!(
            oldconf.theme_mode.as_deref(),
            Some("light" | "dark" | "system")
        ) {
            let mode = match oldconf.theme.as_deref() {
                Some("light" | "system") => "system",
                Some(name) if name.to_ascii_lowercase().contains("dark") => "dark",
                _ => "light",
            };
            oldconf.theme_mode = Some(mode.to_string());
        }
        // Source typography used to share the body settings. Preserve that
        // appearance on upgrade; later writes keep the two modes independent.
        oldconf.editor_source_font_size = oldconf
            .editor_source_font_size
            .or(oldconf.editor_root_font_size);
        oldconf.editor_source_line_height = oldconf
            .editor_source_line_height
            .or_else(|| oldconf.editor_root_line_height.clone());
        merge_options!(
            self,
            oldconf,
            theme,
            theme_mode,
            theme_accent_color,
            theme_use_personal_typography,
            light_theme,
            dark_theme,
            language,
            autosave,
            local_history_enabled,
            auto_update,
            update_check_interval,
            open_file_in_new_window,
            error_reporting_enabled,
            webview_zoom,
            pdf_browser_executable_path,
            copilot_provider,
            copilot_model,
            copilot_enabled,
            ai_chat_send_shortcut,
            editor_full_width,
            editor_width_mode,
            editor_fixed_width,
            editor_enable_preview_tabs,
            editor_typewriter_scroll,
            editor_caret_animation,
            editor_focus_mode,
            editor_placeholder,
            editor_link_edit_mode,
            editor_text_direction,
            editor_insert_date_format,
            editor_root_font_size,
            editor_root_line_height,
            editor_first_line_indent,
            editor_source_font_size,
            editor_source_line_height,
            editor_code_font_size,
            editor_code_line_height,
            editor_code_indent_style,
            editor_code_indent_size,
            editor_code_auto_close_brackets,
            editor_code_whitespace,
            source_code_editor_line_wrap,
            source_code_editor_line_numbers,
            source_code_editor_highlight_active_line,
            embedded_code_editor_line_wrap,
            embedded_code_editor_line_numbers,
            embedded_code_editor_highlight_active_line,
            md_editor_default_mode,
            editor_root_font_family,
            editor_code_font_family,
            wysiwyg_editor_codemirror_line_wrap,
            wysiwyg_editor_live_preview_block_behavior,
            wysiwyg_editor_spellcheck,
            source_code_editor_spellcheck,
            file_exclude_patterns,
            autosave_interval,
            ai_connections,
            ai_credentials,
            extensions_chatgpt_api_style,
            extensions_chatgpt_apibase,
            extensions_chatgpt_apikey,
            extensions_chatgpt_models,
            extensions_chatgpt_request_headers,
            extensions_deepseek_models,
            extensions_deepseek_apibase,
            extensions_deepseek_apikey,
            extensions_deepseek_request_headers,
            extensions_ollama_models,
            extensions_ollama_apibase,
            extensions_ollama_request_headers,
            extensions_google_models,
            extensions_google_apibase,
            extensions_google_apikey,
            extensions_google_request_headers,
            when_paste_image,
            paste_image_save_absolute_path,
            paste_image_save_relative_path,
            paste_image_save_relative_path_rule,
            when_upload_image,
            upload_image_save_absolute_path,
            upload_image_save_relative_path,
            upload_image_save_relative_path_rule,
            dialog_preferences
        );

        self
    }

    pub fn read_with_app(app: &AppHandle) -> Self {
        APP_CONF_CACHE
            .get_or_init(|| {
                let started_at = Instant::now();
                let conf = match Self::read_from_store(app) {
                    Ok(conf) => conf.with_file_exclude_patterns_from_file(),
                    Err(err) => {
                        eprintln!(
                            "Failed to read from store: {}, falling back to defaults",
                            err
                        );
                        Self::default().with_file_exclude_patterns_from_file()
                    }
                };
                tracing::debug!(
                    marker = "config-loaded",
                    elapsed_ms = started_at.elapsed().as_millis() as u64,
                    "Startup config snapshot loaded"
                );
                RwLock::new(Self::new().merge_conf(conf))
            })
            .read()
            .unwrap_or_else(|error| error.into_inner())
            .clone()
    }

    pub fn write_with_app(self, app: &AppHandle) -> Self {
        match self.clone().write_to_store(app) {
            Ok(conf) => {
                conf.write_file_exclude_patterns();
                replace_cached_conf(conf.clone());
                conf
            }
            Err(err) => {
                eprintln!("Failed to write to store: {err}");
                Self::read_with_app(app)
            }
        }
    }

    pub fn try_write_with_app(self, app: &AppHandle) -> Result<Self, String> {
        let conf = self.write_to_store(app)?;
        conf.write_file_exclude_patterns();
        replace_cached_conf(conf.clone());
        Ok(conf)
    }

    pub fn try_reset_with_app(self, app: &AppHandle) -> Result<Self, String> {
        let conf = self.write_to_store(app)?;
        conf.write_file_exclude_patterns();
        let legacy_path = Self::file_path();
        if exists(&legacy_path) {
            let _ = std::fs::remove_file(&legacy_path);
        }
        replace_cached_conf(conf.clone());
        Ok(conf)
    }

    pub fn amend(self, json: Value) -> Self {
        let val = serde_json::to_value(&self).unwrap();
        let mut config: BTreeMap<String, Value> = serde_json::from_value(val).unwrap();
        let new_json: BTreeMap<String, Value> = serde_json::from_value(json).unwrap();

        if new_json.contains_key("editor_full_width") && !new_json.contains_key("editor_width_mode")
        {
            config.remove("editor_width_mode");
        }
        for (k, mut v) in new_json {
            // Each window sends only the remembered choice it changed. Merge
            // entries here, under the shared config writer lock, so another
            // window's choices survive. Null removes one remembered choice.
            if k == "dialog_preferences" && v.is_object() {
                let mut preferences = config
                    .get(&k)
                    .and_then(Value::as_object)
                    .cloned()
                    .unwrap_or_default();
                for (key, action) in v.as_object().unwrap() {
                    if action.is_null() {
                        preferences.remove(key);
                    } else {
                        preferences.insert(key.clone(), action.clone());
                    }
                }
                v = Value::Object(preferences);
            }
            config.insert(k, v);
        }

        match serde_json::to_string_pretty(&config) {
            Ok(_v) => match serde_json::from_value::<AppConf>(serde_json::Value::Object(
                config
                    .into_iter()
                    .collect::<serde_json::Map<String, Value>>(),
            )) {
                Ok(mut updated) => {
                    updated.normalize_editor_width();
                    updated
                }
                Err(_err) => self,
            },
            Err(_err) => self,
        }
    }

    pub fn get_theme_with_app(app: &AppHandle) -> String {
        Self::read_with_app(app).theme.unwrap().to_lowercase()
    }

    pub fn open_file_in_new_window(app: &AppHandle) -> bool {
        Self::read_with_app(app)
            .open_file_in_new_window
            .unwrap_or(true)
    }

    fn theme_id_for_mode(&self, mode: ResolvedThemeMode) -> String {
        let configured = match mode {
            ResolvedThemeMode::Dark => self.dark_theme.as_deref(),
            ResolvedThemeMode::Light => self.light_theme.as_deref(),
        };

        configured
            .filter(|value| !value.trim().is_empty())
            .unwrap_or(match mode {
                ResolvedThemeMode::Dark => "MarkFlowy Dark",
                ResolvedThemeMode::Light => "MarkFlowy Light",
            })
            .to_string()
    }

    pub fn startup_appearance(app: &AppHandle) -> StartupAppearance {
        // A valid dedicated snapshot avoids opening the full settings Store on
        // the pre-window path. Only first-run/upgrade fallback reads the legacy
        // Store, and system mode is re-resolved for every native window.
        // Match config commits' lock order so a newly-created window cannot
        // observe an appearance from the middle of a theme settings commit.
        let _config_guard = CONFIG_STORE_WRITE_LOCK
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        let _write_guard = STARTUP_APPEARANCE_WRITE_LOCK
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        let cached = startup_appearance_cache()
            .read()
            .unwrap_or_else(|error| error.into_inner())
            .clone();
        let source = if cached.is_some() {
            "snapshot"
        } else {
            "fallback"
        };
        let appearance = cached.unwrap_or_else(|| startup_appearance_fallback(app));
        tracing::debug!(
            marker = "bootstrap-appearance",
            source,
            "Startup appearance resolved"
        );

        if appearance.preference == ThemePreference::System {
            appearance.resolve_system_mode(current_resolved_system_mode())
        } else {
            appearance
        }
    }

    pub fn save_startup_appearance(
        app: &AppHandle,
        appearance: StartupAppearance,
    ) -> Result<bool, String> {
        appearance.validate()?;
        // Use the same lock order as config commits. An appearance from action
        // A that arrives after config B is stale and must not recreate the file.
        let _config_guard = CONFIG_STORE_WRITE_LOCK
            .lock()
            .map_err(|_| "Failed to lock config store writer".to_string())?;
        let conf = Self::read_with_app(app);
        if !appearance.matches_conf_identity(&conf) {
            tracing::debug!(
                marker = "appearance-write-stale",
                "Discarded startup appearance whose config identity is no longer current"
            );
            return Ok(false);
        }
        let _write_guard = STARTUP_APPEARANCE_WRITE_LOCK
            .lock()
            .map_err(|_| "Failed to lock startup appearance writer".to_string())?;
        persist_startup_appearance_snapshot(appearance)?;
        Ok(true)
    }

    pub fn theme_mode(app: &AppHandle) -> Theme {
        let conf = Self::read_with_app(app);
        match ThemePreference::from_config(conf.theme_mode.as_deref()) {
            ThemePreference::System => Self::system_theme(),
            ThemePreference::Dark => Theme::Dark,
            ThemePreference::Light => Theme::Light,
        }
    }

    /// Returns None when theme_mode is "system", so the window follows the OS preference.
    /// Otherwise returns Some(Theme) for explicit light/dark mode.
    pub fn theme_mode_for_window(app: &AppHandle) -> Option<Theme> {
        let conf = Self::read_with_app(app);
        ThemePreference::from_config(conf.theme_mode.as_deref()).native_window_theme()
    }

    pub fn theme_mode_with_app(app: &AppHandle) -> Theme {
        Self::theme_mode(app)
    }
}

impl Default for AppConf {
    fn default() -> Self {
        Self::new()
    }
}

pub mod cmd {
    use super::{
        ai_credentials, invalidate_startup_appearance_snapshot, startup_theme_identity_changed, AppConf,
        StartupAppearance, CONFIG_COMMAND_WRITE_QUEUE, CONFIG_STORE_WRITE_LOCK,
        STARTUP_APPEARANCE_COMMAND_WRITE_QUEUE, STARTUP_APPEARANCE_WRITE_LOCK,
    };
    use crate::app::startup_io;
    use tauri::{command, AppHandle, Emitter, WebviewUrl, WebviewWindowBuilder};

    #[command]
    pub async fn get_app_conf(app: AppHandle) -> Result<serde_json::Value, String> {
        startup_io::run(move || {
            let _read_guard = CONFIG_STORE_WRITE_LOCK
                .lock()
                .map_err(|_| "Failed to lock config store reader".to_string())?;
            let current = AppConf::read_with_app(&app);
            let conf = ai_credentials::migrate_once(&app, current);
            ai_credentials::public_settings(&conf)
        })
        .await
        .map_err(|error| format!("Failed to join config reader: {error}"))?
    }

    #[command]
    pub async fn reset_app_conf(app: AppHandle) -> Result<AppConf, String> {
        let _queue_guard = CONFIG_COMMAND_WRITE_QUEUE.lock().await;
        startup_io::run(move || {
            let _write_guard = CONFIG_STORE_WRITE_LOCK
                .lock()
                .map_err(|_| "Failed to lock config store writer".to_string())?;
            let _appearance_guard = STARTUP_APPEARANCE_WRITE_LOCK
                .lock()
                .map_err(|_| "Failed to lock startup appearance writer".to_string())?;
            // Invalidate first: a crash before the config commit will fall back
            // to the still-valid old config instead of a mismatched palette.
            invalidate_startup_appearance_snapshot()?;
            let current = AppConf::read_with_app(&app);
            crate::local_history::init(&app)?;
            let _file_guard = crate::fc::FILE_WRITE_MUTEX
                .lock()
                .map_err(|_| "File write lock unavailable".to_string())?;
            crate::local_history::run(|s| s.set_enabled(true))?;
            let result = AppConf::default().try_reset_with_app(&app);
            if result.is_err() {
                let enabled = current.local_history_enabled.unwrap_or(true);
                crate::local_history::run(move |s| s.set_enabled(enabled))?;
            } else {
                let _ = app.emit("app_conf_change", ());
            }
            let _ = app.emit(
                "local-history-changed",
                serde_json::json!({"operation":"enabled"}),
            );
            result
        })
        .await
        .map_err(|error| format!("Failed to join config reset: {error}"))?
    }

    #[command]
    pub async fn save_app_conf(
        app: AppHandle,
        data: serde_json::Value,
    ) -> Result<serde_json::Value, String> {
        ai_credentials::validate_public_patch(&data)?;
        let _queue_guard = CONFIG_COMMAND_WRITE_QUEUE.lock().await;
        startup_io::run(move || {
            let _write_guard = CONFIG_STORE_WRITE_LOCK
                .lock()
                .map_err(|_| "Failed to lock config store writer".to_string())?;
            let current = AppConf::read_with_app(&app);
            let candidate = current.clone().amend(data);

            let history_changed = current.local_history_enabled != candidate.local_history_enabled;
            if history_changed {
                crate::local_history::init(&app)?;
            }
            let _file_guard = if history_changed {
                Some(
                    crate::fc::FILE_WRITE_MUTEX
                        .lock()
                        .map_err(|_| "File write lock unavailable".to_string())?,
                )
            } else {
                None
            };
            if history_changed {
                let enabled = candidate.local_history_enabled.unwrap_or(true);
                crate::local_history::run(move |s| s.set_enabled(enabled))?;
            }
            let result = if startup_theme_identity_changed(&current, &candidate) {
                let _appearance_guard = STARTUP_APPEARANCE_WRITE_LOCK
                    .lock()
                    .map_err(|_| "Failed to lock startup appearance writer".to_string())?;
                invalidate_startup_appearance_snapshot()
                    .and_then(|_| candidate.try_write_with_app(&app))
            } else {
                candidate.try_write_with_app(&app)
            };
            if result.is_err() && history_changed {
                let enabled = current.local_history_enabled.unwrap_or(true);
                crate::local_history::run(move |s| s.set_enabled(enabled))?;
            }
            if history_changed {
                let _ = app.emit(
                    "local-history-changed",
                    serde_json::json!({"operation":"enabled"}),
                );
            }
            ai_credentials::public_settings(&result?)
        })
        .await
        .map_err(|error| format!("Failed to join config writer: {error}"))?
    }

    #[command]
    pub async fn save_startup_appearance(
        app: AppHandle,
        appearance: StartupAppearance,
    ) -> Result<bool, String> {
        let _queue_guard = STARTUP_APPEARANCE_COMMAND_WRITE_QUEUE.lock().await;
        startup_io::run(move || AppConf::save_startup_appearance(&app, appearance))
            .await
            .map_err(|error| format!("Failed to join startup appearance writer: {error}"))?
    }

    #[command]
    pub fn get_system_theme() -> String {
        AppConf::system_theme_name().to_string()
    }

    #[command]
    pub fn open_conf_window(app: AppHandle) {
        let theme = AppConf::theme_mode_for_window(&app);

        tauri::async_runtime::spawn(async move {
            let conf_win =
                WebviewWindowBuilder::new(&app, "conf", WebviewUrl::App("./setting".into()))
                    .title("markflowy setting")
                    .resizable(true)
                    .fullscreen(false)
                    .theme(theme)
                    .inner_size(1000.0, 600.0)
                    .min_inner_size(500.0, 500.0);

            // #[cfg(target_os = "macos")]
            // {
            //     conf_win = conf_win
            //         .title_bar_style(TitleBarStyle::Overlay)
            //         .hidden_title(true);
            // }

            conf_win.build().unwrap();
        });
    }
}

#[cfg(test)]
mod tests {
    use super::{
        parse_hex_color, read_file_exclude_patterns_from_path, read_startup_appearance_file,
        remove_startup_appearance_file, startup_appearance_changed, startup_theme_identity_changed,
        write_startup_appearance_file, AppConf, ResolvedThemeMode, StartupAppearance,
        StartupPalette, ThemePreference, STARTUP_APPEARANCE_SCHEMA_VERSION, STORE_KEY,
    };
    fn valid_appearance() -> StartupAppearance {
        StartupAppearance {
            schema_version: STARTUP_APPEARANCE_SCHEMA_VERSION,
            theme_id: "MarkFlowy Dark".to_string(),
            preference: ThemePreference::Dark,
            resolved_mode: ResolvedThemeMode::Dark,
            palette: StartupPalette::fallback(ResolvedThemeMode::Dark),
        }
    }

    fn empty_conf() -> AppConf {
        serde_json::from_value(serde_json::json!({})).expect("empty config")
    }

    fn typography_default_conf() -> AppConf {
        // Unit tests do not execute Tauri setup. new() only uses this path to
        // construct the default image directory; it does not write to disk.
        crate::APP_DIR
            .lock()
            .unwrap()
            .entry(0)
            .or_insert_with(std::env::temp_dir);
        AppConf::new()
    }

    #[test]
    fn startup_appearance_defaults_to_light_and_preserves_saved_modes() {
        let fresh = typography_default_conf();
        let appearance = StartupAppearance::fallback_from_conf(&fresh);
        assert_eq!(fresh.theme_mode.as_deref(), Some("light"));
        assert_eq!(appearance.preference, ThemePreference::Light);
        assert_eq!(appearance.resolved_mode, ResolvedThemeMode::Light);
        assert_eq!(appearance.theme_id, "MarkFlowy Light");

        for (saved, expected) in [
            (serde_json::json!({}), "light"),
            (serde_json::json!({ "theme_mode": "dark", "theme": "light" }), "dark"),
            (serde_json::json!({ "theme_mode": "system" }), "system"),
            (serde_json::json!({ "theme": "Paper Dark" }), "dark"),
            (serde_json::json!({ "theme": "light" }), "system"),
        ] {
            let saved: AppConf = serde_json::from_value(saved).expect("saved config");
            let merged = fresh.clone().merge_conf(saved);
            assert_eq!(merged.theme_mode.as_deref(), Some(expected));
        }
    }

    #[test]
    fn editor_width_defaults_and_legacy_migration() {
        let fresh = typography_default_conf();
        let first_read = fresh.clone().merge_conf(fresh.clone());
        assert_eq!(first_read.editor_width_mode.as_deref(), Some("fixed"));
        assert_eq!(first_read.editor_fixed_width, Some(760));
        for (old, expected) in [
            (Some(true), "full"),
            (Some(false), "theme"),
            (None, "theme"),
        ] {
            let mut legacy = empty_conf();
            legacy.editor_full_width = old;
            let upgraded = fresh.clone().merge_conf(legacy);
            assert_eq!(upgraded.editor_width_mode.as_deref(), Some(expected));
            assert_eq!(upgraded.editor_fixed_width, Some(760));
        }
    }

    #[test]
    fn editor_width_remembers_fixed_value_across_modes_and_restarts() {
        let mut conf =
            typography_default_conf().amend(serde_json::json!({"editor_fixed_width": 813}));
        for mode in ["full", "theme", "fixed"] {
            let saved = conf.amend(serde_json::json!({"editor_width_mode": mode}));
            let roundtrip = serde_json::from_value(serde_json::to_value(saved).unwrap()).unwrap();
            conf = typography_default_conf().merge_conf(roundtrip);
            assert_eq!(conf.editor_width_mode.as_deref(), Some(mode));
            assert_eq!(conf.editor_full_width, Some(mode == "full"));
            assert_eq!(conf.editor_fixed_width, Some(813));
        }
        let legacy_write = conf.amend(serde_json::json!({"editor_full_width": true}));
        assert_eq!(legacy_write.editor_width_mode.as_deref(), Some("full"));
        assert_eq!(legacy_write.editor_fixed_width, Some(813));
        let invalid = legacy_write.amend(serde_json::json!({"editor_fixed_width": 9999}));
        assert_eq!(invalid.editor_fixed_width, Some(760));
    }

    #[test]
    fn error_reporting_is_opt_in_and_preserves_explicit_consent() {
        let defaults = typography_default_conf().merge_conf(empty_conf());
        assert_eq!(defaults.error_reporting_enabled, Some(false));
        for enabled in [true, false] {
            let changed = defaults.clone().amend(serde_json::json!({
                "error_reporting_enabled": enabled
            }));
            let saved = serde_json::from_value(serde_json::to_value(changed).unwrap()).unwrap();
            let restored = typography_default_conf().merge_conf(saved);
            assert_eq!(restored.error_reporting_enabled, Some(enabled));
        }
    }

    #[test]
    fn single_files_default_to_new_windows_and_preserve_explicit_choices() {
        let defaults = typography_default_conf().merge_conf(empty_conf());
        assert_eq!(defaults.open_file_in_new_window, Some(true));
        for enabled in [false, true] {
            let changed = defaults.clone().amend(serde_json::json!({
                "open_file_in_new_window": enabled
            }));
            let saved = serde_json::from_value(serde_json::to_value(changed).unwrap()).unwrap();
            let restored = typography_default_conf().merge_conf(saved);
            assert_eq!(restored.open_file_in_new_window, Some(enabled));
        }
    }

    #[test]
    fn pdf_browser_path_defaults_to_automatic_for_legacy_configs() {
        let legacy: AppConf = serde_json::from_value(serde_json::json!({
            "language": "zh",
            "editor_root_font_size": 18
        }))
        .expect("legacy config without a PDF browser setting");
        let restored = typography_default_conf().merge_conf(legacy);
        let value = serde_json::to_value(restored).expect("serialize legacy config");
        assert_eq!(value["language"], "zh");
        assert_eq!(value["editor_root_font_size"], 18);
        assert_eq!(
            value.get("pdf_browser_executable_path"),
            Some(&serde_json::Value::Null)
        );
    }

    #[test]
    fn pdf_browser_path_survives_patches_and_store_json_roundtrip() {
        let directory = tempfile::tempdir().expect("tempdir");
        let path = directory.path().join("markflowy_store.bin");
        for executable in [
            "/Applications/Google Chrome.app",
            "/Users/test/浏览器/Chrome App/Contents/MacOS/Google Chrome",
            "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
            "/usr/bin/google-chrome",
        ] {
            let candidate = typography_default_conf()
                .amend(serde_json::json!({ "pdf_browser_executable_path": executable }))
                .amend(serde_json::json!({ "language": "zh" }));
            let value = serde_json::to_value(candidate).expect("serialize config for Store");
            assert_eq!(value["pdf_browser_executable_path"], executable);

            // Store persists this envelope as JSON. Exercise the actual AppConf
            // schema at both write and reload boundaries without a Tauri app.
            std::fs::write(
                &path,
                serde_json::to_vec(&serde_json::json!({ STORE_KEY: value }))
                    .expect("serialize Store envelope"),
            )
            .expect("save Store envelope");
            let stored: serde_json::Value =
                serde_json::from_slice(&std::fs::read(&path).expect("read Store envelope"))
                    .expect("deserialize Store envelope");
            let saved: AppConf = serde_json::from_value(stored[STORE_KEY].clone())
                .expect("deserialize config from Store");
            let restored = typography_default_conf().merge_conf(saved);
            let reloaded = serde_json::to_value(restored).expect("serialize reloaded config");
            assert_eq!(reloaded["pdf_browser_executable_path"], executable);
            assert_eq!(reloaded["language"], "zh");
        }
    }

    #[test]
    fn pdf_browser_path_can_be_cleared_to_automatic_after_reload() {
        for reset in [
            serde_json::Value::String(String::new()),
            serde_json::Value::Null,
        ] {
            let changed = typography_default_conf().amend(serde_json::json!({
                "pdf_browser_executable_path": "/Applications/Google Chrome.app"
            }));
            let cleared = changed.amend(serde_json::json!({
                "pdf_browser_executable_path": reset
            }));
            let saved: AppConf = serde_json::from_value(
                serde_json::to_value(cleared).expect("serialize cleared config"),
            )
            .expect("deserialize cleared config");
            let restored = typography_default_conf().merge_conf(saved);
            let value = serde_json::to_value(restored).expect("serialize reloaded config");
            assert_eq!(value.get("pdf_browser_executable_path"), Some(&reset));
        }
    }

    #[test]
    fn settings_patches_preserve_other_windows_values_and_dialog_choices() {
        let current = empty_conf().amend(serde_json::json!({
            "language": "en",
            "theme_mode": "dark",
            "error_reporting_enabled": false,
            "extensions_chatgpt_apikey": "new-key",
            "dialog_preferences": { "close": "save", "export": "replace" }
        }));
        let updated = current.amend(serde_json::json!({
            "language": "zh",
            "dialog_preferences": { "delete": "trash" }
        }));
        assert_eq!(updated.language.as_deref(), Some("zh"));
        assert_eq!(updated.theme_mode.as_deref(), Some("dark"));
        assert_eq!(updated.error_reporting_enabled, Some(false));
        assert_eq!(
            updated.extensions_chatgpt_apikey.as_deref(),
            Some("new-key")
        );
        let cleared = updated.amend(serde_json::json!({
            "dialog_preferences": { "close": null, "missing": null }
        }));
        assert_eq!(
            serde_json::to_value(cleared.dialog_preferences).unwrap(),
            serde_json::json!({
                "export": "replace", "delete": "trash"
            })
        );
    }

    #[test]
    fn text_direction_defaults_to_auto_and_survives_config_roundtrip() {
        let defaults = typography_default_conf().merge_conf(empty_conf());
        assert_eq!(defaults.editor_text_direction.as_deref(), Some("auto"));
        for direction in ["rtl", "ltr", "auto"] {
            let changed = defaults.clone().amend(serde_json::json!({
                "editor_text_direction": direction
            }));
            let saved = serde_json::from_value(serde_json::to_value(changed).unwrap()).unwrap();
            let restored = typography_default_conf().merge_conf(saved);
            assert_eq!(restored.editor_text_direction.as_deref(), Some(direction));
        }
    }

    #[test]
    fn typography_defaults_separate_document_and_source() {
        let conf = typography_default_conf().merge_conf(empty_conf());
        assert_eq!(conf.editor_root_font_size, Some(16));
        assert_eq!(conf.editor_root_line_height.as_deref(), Some("1.7"));
        assert_eq!(conf.editor_source_font_size, Some(15));
        assert_eq!(conf.editor_source_line_height.as_deref(), Some("1.6"));
    }

    #[test]
    fn first_line_indent_defaults_off_and_survives_settings_roundtrip() {
        let defaults = typography_default_conf().merge_conf(empty_conf());
        assert_eq!(defaults.editor_first_line_indent, Some(false));
        for enabled in [true, false] {
            let changed = defaults.clone().amend(serde_json::json!({
                "editor_first_line_indent": enabled
            }));
            let saved = serde_json::from_value(serde_json::to_value(changed).unwrap()).unwrap();
            let restored = typography_default_conf().merge_conf(saved);
            assert_eq!(restored.editor_first_line_indent, Some(enabled));
        }
    }

    #[test]
    fn code_editor_defaults_preserve_legacy_display_and_optional_typography() {
        let legacy = empty_conf().amend(serde_json::json!({
            "wysiwyg_editor_codemirror_line_wrap": false
        }));
        let conf = typography_default_conf().merge_conf(legacy);
        assert_eq!(conf.wysiwyg_editor_codemirror_line_wrap, Some(false));
        assert_eq!(conf.editor_code_indent_style.as_deref(), Some("spaces"));
        assert_eq!(conf.editor_code_indent_size.as_deref(), Some("default"));
        assert_eq!(conf.editor_code_auto_close_brackets, Some(true));
        assert_eq!(conf.editor_code_whitespace.as_deref(), Some("off"));
        assert_eq!(conf.editor_code_font_size, None);
        assert_eq!(conf.editor_code_line_height, None);
        let value = serde_json::to_value(conf).unwrap();
        for scope in ["source", "embedded"] {
            for field in ["line_wrap", "line_numbers", "highlight_active_line"] {
                assert_eq!(value[format!("{scope}_code_editor_{field}")], "default");
            }
        }
    }

    #[test]
    fn code_editor_preferences_roundtrip_and_clear_typography_overrides() {
        let patch = serde_json::json!({
            "editor_code_indent_style": "tabs",
            "editor_code_indent_size": "4",
            "editor_code_auto_close_brackets": false,
            "editor_code_whitespace": "trailing",
            "source_code_editor_line_wrap": "off",
            "source_code_editor_line_numbers": "all",
            "source_code_editor_highlight_active_line": "off",
            "embedded_code_editor_line_wrap": "on",
            "embedded_code_editor_line_numbers": "sparse",
            "embedded_code_editor_highlight_active_line": "on",
            "editor_code_font_size": 18,
            "editor_code_line_height": "1.8"
        });
        let changed = typography_default_conf().amend(patch.clone());
        let saved = serde_json::from_value(serde_json::to_value(changed).unwrap()).unwrap();
        let restored = typography_default_conf().merge_conf(saved);
        let value = serde_json::to_value(&restored).unwrap();
        for (key, expected) in patch.as_object().unwrap() {
            assert_eq!(&value[key], expected, "setting {key} must survive reload");
        }
        let cleared = restored.amend(serde_json::json!({
            "editor_code_font_size": null,
            "editor_code_line_height": null,
            "embedded_code_editor_line_wrap": "default"
        }));
        let saved = serde_json::from_value(serde_json::to_value(cleared).unwrap()).unwrap();
        let restored = typography_default_conf().merge_conf(saved);
        assert_eq!(restored.editor_code_font_size, None);
        assert_eq!(restored.editor_code_line_height, None);
        assert_eq!(
            restored.embedded_code_editor_line_wrap.as_deref(),
            Some("default")
        );
        assert_eq!(restored.source_code_editor_line_wrap.as_deref(), Some("off"));
        let reset = typography_default_conf();
        assert_eq!(reset.editor_code_font_size, None);
        assert_eq!(reset.editor_code_line_height, None);
        assert_eq!(reset.editor_code_auto_close_brackets, Some(true));
    }

    #[test]
    fn typography_upgrade_preserves_legacy_values_in_both_modes() {
        let legacy = serde_json::from_value(serde_json::json!({
            "editor_root_font_size": 18,
            "editor_root_line_height": "1.8"
        }))
        .expect("legacy config");
        let conf = typography_default_conf().merge_conf(legacy);
        assert_eq!(conf.editor_root_font_size, Some(18));
        assert_eq!(conf.editor_source_font_size, Some(18));
        assert_eq!(conf.editor_source_line_height.as_deref(), Some("1.8"));
        let changed = conf.amend(serde_json::json!({ "editor_root_font_size": 20 }));
        let roundtrip = serde_json::from_value(serde_json::to_value(changed).unwrap()).unwrap();
        let restored = typography_default_conf().merge_conf(roundtrip);
        assert_eq!(restored.editor_root_font_size, Some(20));
        assert_eq!(restored.editor_source_font_size, Some(18));
    }

    #[test]
    fn typography_upgrade_keeps_explicit_source_preferences() {
        let saved = serde_json::from_value(serde_json::json!({
            "editor_root_font_size": 20,
            "editor_root_line_height": "1.9",
            "editor_source_font_size": 15,
            "editor_source_line_height": "1.6"
        }))
        .expect("saved config");
        let conf = typography_default_conf().merge_conf(saved);
        assert_eq!(conf.editor_source_font_size, Some(15));
        assert_eq!(conf.editor_source_line_height.as_deref(), Some("1.6"));
    }

    #[test]
    fn missing_exclude_patterns_read_has_no_write_side_effect() {
        let directory = tempfile::tempdir().expect("tempdir");
        let path = directory.path().join("markflowy-ignore");

        assert_eq!(
            read_file_exclude_patterns_from_path(&path, Some(".git\n")),
            ".git\n"
        );
        assert!(!path.exists());
    }

    #[test]
    fn startup_appearance_accepts_safe_hex_palettes() {
        assert!(valid_appearance().validate().is_ok());
        assert_eq!(
            parse_hex_color("#123"),
            Some(tauri::webview::Color(17, 34, 51, 255))
        );
        assert_eq!(
            parse_hex_color("#1234"),
            Some(tauri::webview::Color(17, 34, 51, 68))
        );
        assert_eq!(
            parse_hex_color("#123456"),
            Some(tauri::webview::Color(18, 52, 86, 255))
        );
        assert_eq!(
            parse_hex_color("#12345678"),
            Some(tauri::webview::Color(18, 52, 86, 120))
        );
    }

    #[test]
    fn startup_appearance_rejects_css_and_unsupported_schema() {
        let mut appearance = valid_appearance();
        appearance.palette.surface_app = "var(--mf-background)".to_string();
        assert!(appearance.validate().is_err());

        let mut appearance = valid_appearance();
        appearance.schema_version += 1;
        assert!(appearance.validate().is_err());

        let mut appearance = valid_appearance();
        appearance.palette.surface_app = "#13131380".to_string();
        assert!(appearance.validate().is_err());
    }

    #[test]
    fn startup_appearance_rejects_control_characters_in_theme_id() {
        let mut appearance = valid_appearance();
        appearance.theme_id = "dark\nscript".to_string();
        assert!(appearance.validate().is_err());
    }

    #[test]
    fn startup_appearance_only_persists_material_changes() {
        let current = valid_appearance();
        assert!(!startup_appearance_changed(Some(&current), &current));

        let mut changed = current.clone();
        changed.palette.accent = "#1234".to_string();
        assert!(startup_appearance_changed(Some(&current), &changed));
        assert!(startup_appearance_changed(None, &current));
    }

    #[test]
    fn startup_appearance_re_resolves_only_system_mode() {
        let mut system = valid_appearance();
        system.preference = ThemePreference::System;
        let resolved = system.resolve_system_mode(ResolvedThemeMode::Light);
        assert_eq!(resolved.preference, ThemePreference::System);
        assert_eq!(resolved.resolved_mode, ResolvedThemeMode::Light);
        assert_eq!(resolved.theme_id, "MarkFlowy Light");
        assert_eq!(
            resolved.palette,
            StartupPalette::fallback(ResolvedThemeMode::Light)
        );

        let explicit = valid_appearance();
        assert_eq!(
            explicit
                .clone()
                .resolve_system_mode(ResolvedThemeMode::Light),
            explicit
        );
    }

    #[test]
    fn startup_theme_identity_ignores_unrelated_settings() {
        let current = empty_conf();
        let unrelated = current
            .clone()
            .amend(serde_json::json!({ "extensions_chatgpt_apikey": "secret" }));
        assert!(!startup_theme_identity_changed(&current, &unrelated));

        let changed = current
            .clone()
            .amend(serde_json::json!({ "theme_mode": "dark" }));
        assert!(startup_theme_identity_changed(&current, &changed));
    }

    #[test]
    fn startup_appearance_rejects_an_older_theme_identity() {
        let light_conf = empty_conf().amend(serde_json::json!({
            "theme_mode": "light",
            "light_theme": "MarkFlowy Light"
        }));
        assert!(!valid_appearance().matches_conf_identity(&light_conf));

        let dark_conf = empty_conf().amend(serde_json::json!({
            "theme_mode": "dark",
            "dark_theme": "MarkFlowy Dark"
        }));
        assert!(valid_appearance().matches_conf_identity(&dark_conf));
    }

    #[test]
    fn startup_appearance_identity_includes_the_accent_override() {
        let dark_conf = empty_conf().amend(serde_json::json!({
            "theme_mode": "dark",
            "dark_theme": "MarkFlowy Dark",
            "theme_accent_color": "#abc"
        }));
        let mut appearance = valid_appearance();
        assert!(!appearance.matches_conf_identity(&dark_conf));

        appearance.palette.accent = "#aabbcc".to_string();
        assert!(appearance.matches_conf_identity(&dark_conf));
    }

    #[test]
    fn startup_appearance_file_is_small_validated_and_atomic() {
        let directory = tempfile::tempdir().expect("tempdir");
        let path = directory.path().join("startup_appearance_v1.json");
        let appearance = valid_appearance();

        write_startup_appearance_file(&path, &appearance).expect("write appearance");
        assert_eq!(read_startup_appearance_file(&path), Some(appearance));

        let content = std::fs::read_to_string(&path).expect("read appearance file");
        assert!(content.len() < 1024);
        let serialized: serde_json::Value =
            serde_json::from_str(&content).expect("parse appearance file");
        let mut top_level_keys = serialized
            .as_object()
            .expect("appearance object")
            .keys()
            .map(String::as_str)
            .collect::<Vec<_>>();
        top_level_keys.sort_unstable();
        assert_eq!(
            top_level_keys,
            [
                "palette",
                "preference",
                "resolvedMode",
                "schemaVersion",
                "themeId"
            ]
        );
        assert_eq!(
            directory
                .path()
                .read_dir()
                .expect("read temp directory")
                .count(),
            1
        );
    }

    #[test]
    fn startup_appearance_file_rejects_invalid_snapshots() {
        let directory = tempfile::tempdir().expect("tempdir");
        let path = directory.path().join("startup_appearance_v1.json");
        std::fs::write(
            &path,
            r##"{"schemaVersion":1,"themeId":"unsafe","preference":"dark","resolvedMode":"dark","palette":{"surfaceApp":"var(--secret)","surfacePanel":"#111","surfaceToolbar":"#111","foreground":"#fff","mutedForeground":"#aaa","border":"#333","accent":"#09f"}}"##,
        )
        .expect("write invalid appearance");

        assert_eq!(read_startup_appearance_file(&path), None);
    }

    #[test]
    fn ai_chat_send_shortcut_defaults_to_enter_and_persists_override() {
        let fresh = typography_default_conf();
        assert_eq!(fresh.ai_chat_send_shortcut.as_deref(), Some("enter"));

        let legacy = empty_conf();
        let merged = typography_default_conf().merge_conf(legacy);
        assert_eq!(merged.ai_chat_send_shortcut.as_deref(), Some("enter"));

        let updated = merged.amend(serde_json::json!({
            "ai_chat_send_shortcut": "shift_enter"
        }));
        assert_eq!(updated.ai_chat_send_shortcut.as_deref(), Some("shift_enter"));

        let preserved = typography_default_conf().merge_conf(updated);
        assert_eq!(
            preserved.ai_chat_send_shortcut.as_deref(),
            Some("shift_enter")
        );
    }

    #[test]
    fn startup_appearance_file_invalidation_is_idempotent() {
        let directory = tempfile::tempdir().expect("tempdir");
        let path = directory.path().join("startup_appearance_v1.json");
        write_startup_appearance_file(&path, &valid_appearance()).expect("write appearance");

        remove_startup_appearance_file(&path).expect("invalidate appearance");
        assert!(!path.exists());
        remove_startup_appearance_file(&path).expect("repeat invalidation");
    }
}
