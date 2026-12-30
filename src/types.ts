export type PositionMode = "bottom" | "top" | "left" | "right" | "floating";
export type Orientation = "horizontal" | "vertical" | "free";
export type Alignment = "start" | "center" | "end";
export type AutoHideMotion = "easing" | "mickey" | "spring" | "pop";
export type SettingsTheme = "dark" | "light";
export type LocaleSetting = "system" | "ko" | "en";

export interface DockAppItem {
  id: string;
  name: string;
  path: string;
  iconCacheFile?: string | null;
  iconDataUrl?: string | null;
}

export interface MonitorInfo {
  id: string;
  name: string;
  isPrimary: boolean;
  width: number;
  height: number;
}

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  releaseName: string;
  body: string;
  htmlUrl: string;
}

export interface DockConfig {
  apps: DockAppItem[];
  positionMode: PositionMode;
  targetMonitor?: string | null;
  floatingOrientation: Orientation;
  floatingX?: number | null;
  floatingY?: number | null;
  floatingWidth: number;
  floatingHeight: number;
  edgeOffset: number;
  iconSize: number;
  iconGap: number;
  dockPadding: number;
  alignment: Alignment;
  backgroundColor: string;
  backgroundOpacity: number;
  backdropBlur: boolean;
  borderColor: string;
  borderOpacity: number;
  borderWidth: number;
  borderRadius: number;
  hoverBorderColor: string;
  hoverBorderOpacity: number;
  hoverBorderWidth: number;
  showAddButton: boolean;
  alwaysOnTop: boolean;
  reserveScreenArea: boolean;
  reserveGap: number;
  autoHide: boolean;
  autoHideMotionEnabled: boolean;
  autoHideMotion: AutoHideMotion;
  autoHideShowDurationMs: number;
  autoHideHideDurationMs: number;
  settingsTheme: SettingsTheme;
  locale: LocaleSetting;
  autostart: boolean;
}

export const DEFAULT_CONFIG: DockConfig = {
  apps: [],
  positionMode: "bottom",
  targetMonitor: null,
  floatingOrientation: "horizontal",
  floatingX: null,
  floatingY: null,
  floatingWidth: 280,
  floatingHeight: 160,
  edgeOffset: 14,
  iconSize: 48,
  iconGap: 10,
  dockPadding: 10,
  alignment: "center",
  backgroundColor: "#18181b",
  backgroundOpacity: 0.78,
  backdropBlur: true,
  borderColor: "#ffffff",
  borderOpacity: 0.22,
  borderWidth: 1,
  borderRadius: 18,
  hoverBorderColor: "#38bdf8",
  hoverBorderOpacity: 1,
  hoverBorderWidth: 2,
  showAddButton: true,
  alwaysOnTop: true,
  reserveScreenArea: false,
  reserveGap: 8,
  autoHide: false,
  autoHideMotionEnabled: true,
  autoHideMotion: "easing",
  autoHideShowDurationMs: 1000,
  autoHideHideDurationMs: 1000,
  settingsTheme: "dark",
  locale: "system",
  autostart: false,
};

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean.padEnd(6, "0").slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) {
    return `rgba(24, 24, 27, ${alpha})`;
  }
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

export function getEffectiveOrientation(config: DockConfig): Orientation {
  if (config.positionMode === "left" || config.positionMode === "right") {
    return "vertical";
  }
  if (config.positionMode === "top" || config.positionMode === "bottom") {
    return "horizontal";
  }
  return config.floatingOrientation;
}
