import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useStrings } from "../i18n";
import { checkForUpdates } from "../utils/updater";
import {
  AppWindow,
  FolderOpen,
  GripVertical,
  Image as ImageIcon,
  Minimize2,
  Play,
  Plus,
  Settings,
  Trash2,
} from "lucide-react";
import {
  DEFAULT_CONFIG,
  DockAppItem,
  DockConfig,
  getEffectiveOrientation,
  hexToRgba,
} from "../types";

interface ContextMenuState {
  app: DockAppItem;
  x: number;
  y: number;
}

const TOOLTIP_MARGIN_V = 38;
const TOOLTIP_MARGIN_H = 124;
const EDGE_PAD = 4;
const MENU_W = 160;
const MENU_H = 152;
const MENU_MARGIN = 6;
const LONG_PRESS_MS = 250;
const IS_MAC =
  typeof navigator !== "undefined" &&
  /mac/i.test(navigator.platform || navigator.userAgent);

export function DockView() {
  const [config, setConfig] = useState<DockConfig>(DEFAULT_CONFIG);
  const t = useStrings(config.locale);
  const [loaded, setLoaded] = useState(false);
  const [isWindowFocused, setIsWindowFocused] = useState(() =>
    typeof document !== "undefined" ? document.hasFocus() : true
  );
  const [hoveredDock, setHoveredDock] = useState(false);
  const [hoveredAppId, setHoveredAppId] = useState<string | null>(null);
  const isWindowFocusedRef = useRef(isWindowFocused);
  const [isDragOverExternal, setIsDragOverExternal] = useState(false);
  const [externalDropIndex, setExternalDropIndex] = useState<number | null>(null);
  const [internalDragAppId, setInternalDragAppId] = useState<string | null>(null);
  const [isResizingFree, setIsResizingFree] = useState(false);
  const [pathExistsMap, setPathExistsMap] = useState<Record<string, boolean>>({});
  const [runningMap, setRunningMap] = useState<Record<string, boolean>>({});
  const [monitorRevision, setMonitorRevision] = useState(0);
  const [isAutoHidden, setIsAutoHidden] = useState(false);
  const [autoHideAnimKey, setAutoHideAnimKey] = useState(0);
  const hasAutoHideToggledRef = useRef(false);
  const autoHideIgnoreTimerRef = useRef<number | null>(null);
  const isAutoHiddenRef = useRef(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const configRef = useRef<DockConfig>(DEFAULT_CONFIG);
  const isVerticalRef = useRef(false);
  const isFreeWindowRef = useRef(false);
  const appSlotRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const externalDropIndexRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef(false);
  const isResizingFreeRef = useRef(false);
  const liveResizeRafRef = useRef<number | null>(null);
  const liveResizeSizeRef = useRef<{ w: number; h: number } | null>(null);
  const internalDragRef = useRef<{
    appId: string;
    startX: number;
    startY: number;
    lastClientX: number;
    lastClientY: number;
    pointerOffsetX: number;
    pointerOffsetY: number;
    translateX: number;
    translateY: number;
    active: boolean;
    changed: boolean;
    timerId: number | null;
  } | null>(null);
  const hasRestoredFloatingRef = useRef(false);
  const prevTargetMonitorRef = useRef<string | null | undefined>(undefined);
  const suppressMoveSaveRef = useRef(true);
  const moveSaveTimerRef = useRef<number | null>(null);
  const resizeSaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  const orientation = useMemo(() => getEffectiveOrientation(config), [config]);
  const isVertical = orientation === "vertical";
  const isFreeWindow =
    config.positionMode === "floating" && config.floatingOrientation === "free";

  useEffect(() => {
    isVerticalRef.current = isVertical;
    isFreeWindowRef.current = isFreeWindow;
  }, [isVertical, isFreeWindow]);

  const getExternalShiftForIndex = useCallback(
    (index: number, dropIdx: number | null, iconSize: number): number => {
      if (dropIdx === null) return 0;
      const shiftPx = Math.max(8, Math.round(iconSize * 0.22));
      return index < dropIdx ? -shiftPx : shiftPx;
    },
    []
  );

  const computeExternalDropIndex = useCallback(
    (position?: { x: number; y: number }): number => {
      const apps = configRef.current.apps;
      if (apps.length === 0 || !position) {
        return apps.length;
      }

      // macOS wry reports draggingLocation in logical points; Windows reports physical pixels
      const scale = IS_MAC ? 1 : window.devicePixelRatio || 1;
      const clientX = position.x / scale;
      const clientY = position.y / scale;
      const curDropIdx = externalDropIndexRef.current;
      const iconSize = configRef.current.iconSize;

      if (isFreeWindowRef.current) {
        for (let i = 0; i < apps.length; i += 1) {
          const el = appSlotRefs.current.get(apps[i].id);
          if (!el) continue;
          const rect = el.getBoundingClientRect();
          const appliedShiftX = getExternalShiftForIndex(i, curDropIdx, iconSize) * 0.5;
          const baseLeft = rect.left - appliedShiftX;
          if (clientY < rect.top) {
            return i;
          }
          if (clientY <= rect.bottom && clientX < baseLeft + rect.width / 2) {
            return i;
          }
        }
        return apps.length;
      }

      const vertical = isVerticalRef.current;
      for (let i = 0; i < apps.length; i += 1) {
        const el = appSlotRefs.current.get(apps[i].id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        const appliedShift = getExternalShiftForIndex(i, curDropIdx, iconSize);
        const mid = vertical
          ? rect.top - appliedShift + rect.height / 2
          : rect.left - appliedShift + rect.width / 2;
        const cursor = vertical ? clientY : clientX;
        if (cursor < mid) {
          return i;
        }
      }

      return apps.length;
    },
    [getExternalShiftForIndex]
  );

  const checkRunningApps = useCallback(async (apps: DockAppItem[]) => {
    if (apps.length === 0) {
      setRunningMap({});
      return;
    }
    try {
      const results = await invoke<boolean[]>("check_apps_running", {
        paths: apps.map((a) => a.path),
      });
      const next: Record<string, boolean> = {};
      apps.forEach((app, idx) => {
        next[app.id] = results[idx] ?? false;
      });
      setRunningMap(next);
    } catch {
      // ignore
    }
  }, []);

  const checkPaths = useCallback(async (apps: DockAppItem[]) => {
    if (apps.length === 0) {
      setPathExistsMap({});
      return;
    }
    try {
      const results = await invoke<boolean[]>("check_paths_exist", {
        paths: apps.map((a) => a.path),
      });
      const next: Record<string, boolean> = {};
      apps.forEach((app, idx) => {
        next[app.id] = results[idx] ?? true;
      });
      setPathExistsMap(next);
    } catch {
      // ignore
    }
  }, []);

  const persistConfig = useCallback(async (next: DockConfig) => {
    setConfig(next);
    try {
      await invoke("save_config", { config: next });
    } catch (err) {
      console.error("Failed to save config:", err);
    }
  }, []);

  useEffect(() => {
    let unlistenConfig: (() => void) | undefined;
    let unlistenPreview: (() => void) | undefined;
    let unlistenFocusChanged: (() => void) | undefined;
    let unlistenDragDrop: (() => void) | undefined;
    let unlistenMoved: (() => void) | undefined;
    let unlistenResized: (() => void) | undefined;
    let unlistenAutoHide: (() => void) | undefined;
    let unlistenMonitors: (() => void) | undefined;

    (async () => {
      try {
        const cfg = await invoke<DockConfig>("load_config");
        setConfig(cfg);
        setLoaded(true);
        checkPaths(cfg.apps);
        checkRunningApps(cfg.apps);
      } catch (err) {
        console.error("Failed to load config:", err);
        setLoaded(true);
      }

      unlistenAutoHide = await listen<{ hidden: boolean }>(
        "auto-hide-state",
        (event) => {
          const nextHidden = event.payload.hidden;
          if (isAutoHiddenRef.current === nextHidden) return;
          isAutoHiddenRef.current = nextHidden;
          hasAutoHideToggledRef.current = true;
          setIsAutoHidden(nextHidden);
          setAutoHideAnimKey((k) => k + 1);

          if (autoHideIgnoreTimerRef.current !== null) {
            window.clearTimeout(autoHideIgnoreTimerRef.current);
            autoHideIgnoreTimerRef.current = null;
          }

          if (nextHidden) {
            const hideMs = configRef.current.autoHideHideDurationMs ?? 1000;
            const delay = configRef.current.autoHideMotionEnabled
              ? hideMs + 40
              : 20;
            autoHideIgnoreTimerRef.current = window.setTimeout(() => {
              autoHideIgnoreTimerRef.current = null;
              if (isAutoHiddenRef.current) {
                void invoke("set_dock_ignore_cursor", { ignore: true }).catch(() => {});
              }
            }, delay);
          } else {
            void invoke("set_dock_ignore_cursor", { ignore: false }).catch(() => {});
          }
        }
      );

      void checkForUpdates().then((updateInfo) => {
        if (updateInfo) {
          void invoke("open_update_window", { updateInfo }).catch(() => {});
        }
      });

      unlistenMonitors = await listen("monitors-changed", () => {
        setMonitorRevision((r) => r + 1);
      });

      unlistenConfig = await listen<DockConfig>("config-updated", (event) => {
        setConfig(event.payload);
        checkPaths(event.payload.apps);
        checkRunningApps(event.payload.apps);
      });

      unlistenPreview = await listen<DockConfig>("config-preview", (event) => {
        setConfig(event.payload);
        checkPaths(event.payload.apps);
        checkRunningApps(event.payload.apps);
      });

      const appWin = getCurrentWindow();
      try {
        const focused = await appWin.isFocused();
        isWindowFocusedRef.current = focused;
        setIsWindowFocused(focused);
        if (!focused) {
          setHoveredDock(false);
          setHoveredAppId(null);
        }
      } catch {
        // ignore
      }

      unlistenFocusChanged = await appWin.onFocusChanged(({ payload: focused }) => {
        isWindowFocusedRef.current = focused;
        setIsWindowFocused(focused);
        if (focused) {
          checkPaths(configRef.current.apps);
          checkRunningApps(configRef.current.apps);
        } else {
          setHoveredDock(false);
          setHoveredAppId(null);
        }
      });
      unlistenMoved = await appWin.onMoved(() => {
        if (suppressMoveSaveRef.current) return;
        if (configRef.current.positionMode !== "floating") return;
        if (moveSaveTimerRef.current !== null) {
          window.clearTimeout(moveSaveTimerRef.current);
        }
        moveSaveTimerRef.current = window.setTimeout(async () => {
          try {
            if (suppressMoveSaveRef.current) return;
            const current = configRef.current;
            if (current.positionMode !== "floating") return;
            const [x, y] = await invoke<[number, number]>("get_main_window_position");
            if (
              Math.abs((current.floatingX ?? -99999) - x) > 1 ||
              Math.abs((current.floatingY ?? -99999) - y) > 1
            ) {
              await persistConfig({ ...current, floatingX: x, floatingY: y });
            }
          } catch {
            // ignore
          }
        }, 150);
      });

      unlistenResized = await appWin.onResized(async ({ payload }) => {
        if (isResizingFreeRef.current) {
          // Live-follow native resize: update dock size once per animation frame
          const scale = await appWin.scaleFactor();
          liveResizeSizeRef.current = {
            w: payload.width / scale,
            h: payload.height / scale,
          };
          if (liveResizeRafRef.current === null) {
            liveResizeRafRef.current = window.requestAnimationFrame(() => {
              liveResizeRafRef.current = null;
              const size = liveResizeSizeRef.current;
              if (!size || !isResizingFreeRef.current) return;
              const latest = configRef.current;
              const nextCfg = {
                ...latest,
                floatingWidth: Math.round(size.w - EDGE_PAD * 2),
                floatingHeight: Math.round(size.h - TOOLTIP_MARGIN_V - EDGE_PAD),
              };
              configRef.current = nextCfg;
              setConfig(nextCfg);
            });
          }
          return;
        }
        if (suppressMoveSaveRef.current) return;
        const current = configRef.current;
        if (
          current.positionMode !== "floating" ||
          current.floatingOrientation !== "free"
        ) {
          return;
        }
        if (resizeSaveTimerRef.current !== null) {
          window.clearTimeout(resizeSaveTimerRef.current);
        }
        resizeSaveTimerRef.current = window.setTimeout(async () => {
          try {
            const latest = configRef.current;
            if (
              latest.positionMode !== "floating" ||
              latest.floatingOrientation !== "free"
            ) {
              return;
            }
            const scale = await appWin.scaleFactor();
            const logicalW = payload.width / scale;
            const logicalH = payload.height / scale;
            const nextDockW = Math.max(
              latest.iconSize + latest.dockPadding * 2 + latest.borderWidth * 2,
              Math.round(logicalW - EDGE_PAD * 2)
            );
            const nextDockH = Math.max(
              latest.iconSize + latest.dockPadding * 2 + latest.borderWidth * 2,
              Math.round(logicalH - TOOLTIP_MARGIN_V - EDGE_PAD)
            );
            if (
              Math.abs((latest.floatingWidth ?? 280) - nextDockW) > 2 ||
              Math.abs((latest.floatingHeight ?? 160) - nextDockH) > 2
            ) {
              await persistConfig({
                ...latest,
                floatingWidth: nextDockW,
                floatingHeight: nextDockH,
              });
            }
          } catch {
            // ignore
          }
        }, 120);
      });

      unlistenDragDrop = await appWin.onDragDropEvent(async (event) => {
        const payload = event.payload;
        if (payload.type === "enter" || payload.type === "over") {
          setIsDragOverExternal(true);
          const nextIdx = computeExternalDropIndex(payload.position);
          if (externalDropIndexRef.current !== nextIdx) {
            externalDropIndexRef.current = nextIdx;
            setExternalDropIndex(nextIdx);
          }
        } else if (payload.type === "leave") {
          setIsDragOverExternal(false);
          externalDropIndexRef.current = null;
          setExternalDropIndex(null);
        } else if (payload.type === "drop") {
          const dropIdx = payload.position
            ? computeExternalDropIndex(payload.position)
            : (externalDropIndexRef.current ?? configRef.current.apps.length);
          setIsDragOverExternal(false);
          externalDropIndexRef.current = null;
          setExternalDropIndex(null);
          const paths = payload.paths ?? [];
          if (paths.length === 0) return;

          const current = configRef.current;
          const existingPaths = new Set(current.apps.map((a) => a.path));
          const added: DockAppItem[] = [];

          for (const p of paths) {
            const normalized = p.trim().replace(/[/\\]+$/, "");
            if (!normalized || existingPaths.has(normalized)) continue;
            try {
              const item = await invoke<DockAppItem>("add_app_from_path", {
                path: normalized,
                fromDrop: true,
              });
              added.push(item);
              existingPaths.add(item.path);
            } catch (e) {
              console.error("add_app_from_path error:", e);
            }
          }

          if (added.length > 0) {
            const insertAt = Math.max(0, Math.min(dropIdx, current.apps.length));
            const nextApps = [...current.apps];
            nextApps.splice(insertAt, 0, ...added);
            const next = { ...current, apps: nextApps };
            await persistConfig(next);
            checkPaths(next.apps);
          }
        }
      });
    })();

    const onFocus = () => {
      isWindowFocusedRef.current = true;
      setIsWindowFocused(true);
      checkPaths(configRef.current.apps);
    };
    const onBlur = () => {
      isWindowFocusedRef.current = false;
      setIsWindowFocused(false);
      setHoveredDock(false);
      setHoveredAppId(null);
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);

    return () => {
      unlistenConfig?.();
      unlistenPreview?.();
      unlistenFocusChanged?.();
      unlistenDragDrop?.();
      unlistenMoved?.();
      unlistenResized?.();
      unlistenAutoHide?.();
      unlistenMonitors?.();
      if (autoHideIgnoreTimerRef.current !== null) {
        window.clearTimeout(autoHideIgnoreTimerRef.current);
      }
      if (moveSaveTimerRef.current !== null) {
        window.clearTimeout(moveSaveTimerRef.current);
      }
      if (resizeSaveTimerRef.current !== null) {
        window.clearTimeout(resizeSaveTimerRef.current);
      }
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, [checkPaths, checkRunningApps, computeExternalDropIndex, persistConfig]);

  // Periodically check which dock apps are currently running
  useEffect(() => {
    if (!loaded) return;
    const timer = window.setInterval(() => {
      void checkRunningApps(configRef.current.apps);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [loaded, checkRunningApps]);

  // Sync auto-hide state with Rust backend (only active in docked modes)
  const isDockedMode = config.positionMode !== "floating";
  const autoHideActive = Boolean(config.autoHide) && isDockedMode;
  const holdDockVisible = Boolean(
    isDragOverExternal || contextMenu || internalDragAppId || isResizingFree
  );

  useEffect(() => {
    if (!loaded) return;
    if (!autoHideActive) {
      if (isAutoHiddenRef.current) {
        isAutoHiddenRef.current = false;
        setIsAutoHidden(false);
      }
      hasAutoHideToggledRef.current = false;
      if (autoHideIgnoreTimerRef.current !== null) {
        window.clearTimeout(autoHideIgnoreTimerRef.current);
        autoHideIgnoreTimerRef.current = null;
      }
    }
    void invoke("set_auto_hide_state", {
      enabled: autoHideActive,
      positionMode: config.positionMode,
      holdVisible: holdDockVisible,
    }).catch(() => {});
  }, [loaded, autoHideActive, config.positionMode, holdDockVisible]);

  // Compute exact window & dock dimensions whenever config changes
  const layoutMetrics = useMemo(() => {
    const itemCount =
      config.apps.length +
      (config.showAddButton ? 1 : 0) +
      (config.apps.length === 0 && !config.showAddButton ? 1 : 0);

    let dockW: number;
    let dockH: number;
    let padTop = EDGE_PAD;
    let padBottom = EDGE_PAD;
    let padLeft = EDGE_PAD;
    let padRight = EDGE_PAD;

    if (isFreeWindow) {
      padTop = TOOLTIP_MARGIN_V;
      const minSingle =
        config.iconSize + config.dockPadding * 2 + config.borderWidth * 2;
      dockW = Math.max(config.floatingWidth || 280, minSingle);
      const innerW = Math.max(
        config.iconSize,
        dockW - config.dockPadding * 2 - config.borderWidth * 2
      );
      const cols = Math.max(
        1,
        Math.floor((innerW + config.iconGap) / (config.iconSize + config.iconGap))
      );
      const rows = Math.max(1, Math.ceil(itemCount / cols));
      const minDockH =
        rows * config.iconSize +
        Math.max(0, rows - 1) * config.iconGap +
        config.dockPadding * 2 +
        config.borderWidth * 2;
      dockH = Math.max(config.floatingHeight || 160, minDockH);
    } else {
      const gripExtra = config.positionMode === "floating" ? 18 : 0;
      const primaryContent =
        itemCount * config.iconSize +
        Math.max(0, itemCount - 1) * config.iconGap +
        config.dockPadding * 2 +
        config.borderWidth * 2 +
        gripExtra;
      const crossContent =
        config.iconSize + config.dockPadding * 2 + config.borderWidth * 2;

      dockW = isVertical ? crossContent : primaryContent;
      dockH = isVertical ? primaryContent : crossContent;

      if (config.positionMode === "top") {
        padBottom = TOOLTIP_MARGIN_V;
      } else if (config.positionMode === "left") {
        padRight = TOOLTIP_MARGIN_H;
      } else if (config.positionMode === "right") {
        padLeft = TOOLTIP_MARGIN_H;
      } else if (isVertical) {
        padRight = TOOLTIP_MARGIN_H;
      } else {
        padTop = TOOLTIP_MARGIN_V;
      }
    }

    // Reserve extra space if context menu is open so it never clips or shifts the dock
    const basePadTop = padTop;
    const basePadLeft = padLeft;
    if (contextMenu) {
      if (config.positionMode === "top") {
        padBottom = Math.max(padBottom, MENU_H + MENU_MARGIN * 2);
      } else if (config.positionMode === "bottom") {
        padTop = Math.max(padTop, MENU_H + MENU_MARGIN * 2);
      } else if (config.positionMode === "left") {
        padRight = Math.max(padRight, MENU_W + MENU_MARGIN * 2);
      } else if (config.positionMode === "right") {
        padLeft = Math.max(padLeft, MENU_W + MENU_MARGIN * 2);
      }
    }

    const baseWinW = dockW + padLeft + padRight;
    const baseWinH = dockH + padTop + padBottom;
    const winW = contextMenu
      ? Math.max(baseWinW, MENU_W + MENU_MARGIN * 2)
      : baseWinW;
    const winH = contextMenu
      ? Math.max(baseWinH, MENU_H + MENU_MARGIN * 2)
      : baseWinH;

    return {
      dockW,
      dockH,
      padTop,
      padBottom,
      padLeft,
      padRight,
      menuOffsetX: padLeft - basePadLeft,
      menuOffsetY: padTop - basePadTop,
      winW,
      winH,
    };
  }, [config, isVertical, isFreeWindow, contextMenu]);

  const contextMenuPos = useMemo(() => {
    if (!contextMenu) return null;
    const anchorX = contextMenu.x + layoutMetrics.menuOffsetX;
    const anchorY = contextMenu.y + layoutMetrics.menuOffsetY;

    let rawLeft = anchorX;
    let rawTop = anchorY;

    if (config.positionMode === "top") {
      rawTop = anchorY;
    } else if (config.positionMode === "bottom") {
      rawTop = anchorY - MENU_H;
    } else if (config.positionMode === "left") {
      rawLeft = anchorX;
    } else if (config.positionMode === "right") {
      rawLeft = anchorX - MENU_W;
    }

    const maxLeft = Math.max(MENU_MARGIN, layoutMetrics.winW - MENU_W - MENU_MARGIN);
    const maxTop = Math.max(MENU_MARGIN, layoutMetrics.winH - MENU_H - MENU_MARGIN);

    return {
      left: Math.max(MENU_MARGIN, Math.min(rawLeft, maxLeft)),
      top: Math.max(MENU_MARGIN, Math.min(rawTop, maxTop)),
    };
  }, [contextMenu, config.positionMode, layoutMetrics]);

  useEffect(() => {
    if (!loaded || isResizingFree) return;
    void invoke("sync_main_always_on_top", {
      alwaysOnTop: config.alwaysOnTop,
    }).catch(() => {});
  }, [loaded, config.alwaysOnTop]);

  // Sync screen area reservation (Windows AppBar / macOS AX overlap avoidance)
  useEffect(() => {
    if (!loaded) return;
    void invoke("update_cursor_passthrough", {
      padTop: layoutMetrics.padTop,
      padBottom: layoutMetrics.padBottom,
      padLeft: layoutMetrics.padLeft,
      padRight: layoutMetrics.padRight,
      holdCapture: Boolean(
        contextMenu || isDragOverExternal || internalDragAppId || isResizingFree
      ),
    }).catch(() => {});
  }, [
    loaded,
    layoutMetrics.padTop,
    layoutMetrics.padBottom,
    layoutMetrics.padLeft,
    layoutMetrics.padRight,
    contextMenu,
    isDragOverExternal,
    internalDragAppId,
    isResizingFree,
  ]);

  useEffect(() => {
    if (!loaded) return;
    void invoke("set_reserve_screen_area", {
      enabled: Boolean(config.reserveScreenArea),
      positionMode: config.positionMode,
      alwaysOnTop: config.alwaysOnTop,
      gap: config.reserveGap ?? 8,
      padTop: layoutMetrics.padTop,
      padBottom: layoutMetrics.padBottom,
      padLeft: layoutMetrics.padLeft,
      padRight: layoutMetrics.padRight,
    }).catch(() => {});
  }, [
    loaded,
    config.reserveScreenArea,
    config.reserveGap,
    config.positionMode,
    config.alwaysOnTop,
    layoutMetrics.padTop,
    layoutMetrics.padBottom,
    layoutMetrics.padLeft,
    layoutMetrics.padRight,
  ]);

  useEffect(() => {
    if (!loaded || isResizingFree) return;
    const restoreFloatingPos = !hasRestoredFloatingRef.current;
    const currentTarget = config.targetMonitor ?? null;
    const moveToTargetMonitor =
      hasRestoredFloatingRef.current &&
      prevTargetMonitorRef.current !== undefined &&
      prevTargetMonitorRef.current !== currentTarget;
    prevTargetMonitorRef.current = currentTarget;
    hasRestoredFloatingRef.current = true;
    suppressMoveSaveRef.current = true;
    invoke("update_dock_geometry", {
      width: layoutMetrics.winW,
      height: layoutMetrics.winH,
      positionMode: config.positionMode,
      alignment: config.alignment,
      edgeOffset: config.edgeOffset,
      floatingX: config.floatingX ?? null,
      floatingY: config.floatingY ?? null,
      restoreFloatingPos,
      resizable: isFreeWindow,
      targetMonitor: currentTarget,
      moveToTargetMonitor,
    })
      .catch((err) => console.error("update_dock_geometry failed:", err))
      .finally(() => {
        window.setTimeout(() => {
          suppressMoveSaveRef.current = false;
        }, 250);
      });
  }, [
    loaded,
    layoutMetrics.winW,
    layoutMetrics.winH,
    config.positionMode,
    config.alignment,
    config.edgeOffset,
    config.targetMonitor,
    isFreeWindow,
    isResizingFree,
    monitorRevision,
  ]);

  const handleAddAppsClick = async () => {
    try {
      const paths = await invoke<string[]>("pick_app_files", {
        title: t.pickAppsTitle,
      });
      if (!paths || paths.length === 0) return;
      const existing = new Set(config.apps.map((a) => a.path));
      const added: DockAppItem[] = [];

      for (const p of paths) {
        if (!p || existing.has(p)) continue;
        const item = await invoke<DockAppItem>("add_app_from_path", { path: p });
        added.push(item);
        existing.add(item.path);
      }

      if (added.length > 0) {
        const next = { ...config, apps: [...config.apps, ...added] };
        await persistConfig(next);
        checkPaths(next.apps);
      }
    } catch (err) {
      console.error("Failed to pick apps:", err);
    }
  };

  const handleLaunchApp = async (app: DockAppItem) => {
    if (suppressNextClickRef.current) return;
    setContextMenu(null);
    try {
      await invoke("launch_app", { path: app.path });
      window.setTimeout(() => {
        void checkRunningApps(configRef.current.apps);
      }, 900);
    } catch (err) {
      console.error("Launch failed:", err);
      checkPaths(config.apps);
    }
  };

  const handleRemoveApp = async (appId: string) => {
    setContextMenu(null);
    const next = {
      ...config,
      apps: config.apps.filter((a) => a.id !== appId),
    };
    await persistConfig(next);
  };

  const handleChangeCustomIcon = async (app: DockAppItem) => {
    setContextMenu(null);
    try {
      const selected = await invoke<string | null>("pick_image_file", {
        title: t.pickIconTitle,
      });
      if (!selected) return;
      const [cacheFile, dataUrl] = await invoke<[string, string]>(
        "set_custom_icon",
        { appId: app.id, imagePath: selected }
      );
      const next = {
        ...config,
        apps: config.apps.map((a) =>
          a.id === app.id
            ? { ...a, iconCacheFile: cacheFile, iconDataUrl: dataUrl }
            : a
        ),
      };
      await persistConfig(next);
    } catch (err) {
      console.error("Failed to set custom icon:", err);
    }
  };

  const handleFloatingDragStart = async (e: React.MouseEvent) => {
    if (config.positionMode !== "floating") return;
    if ((e.target as HTMLElement).closest("[data-no-drag='true']")) return;
    try {
      await getCurrentWindow().startDragging();
    } catch {
      // ignore
    }
  };

  const syncInternalDragTransform = useCallback(() => {
    const state = internalDragRef.current;
    if (!state || !state.active) return;
    const el = appSlotRefs.current.get(state.appId);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const baseLeft = rect.left - state.translateX;
    const baseTop = rect.top - state.translateY;
    const nextX = state.lastClientX - state.pointerOffsetX - baseLeft;
    const nextY = state.lastClientY - state.pointerOffsetY - baseTop;
    state.translateX = nextX;
    state.translateY = nextY;
    el.style.transform = `translate3d(${nextX}px, ${nextY}px, 0) scale(1.12)`;
  }, []);

  useLayoutEffect(() => {
    if (internalDragAppId) {
      syncInternalDragTransform();
    }
  }, [config.apps, internalDragAppId, syncInternalDragTransform]);

  const handleAppPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, appId: string) => {
      if (e.button !== 0) return;
      if (configRef.current.apps.length <= 1) return;
      const el = appSlotRefs.current.get(appId);
      if (!el) return;
      const rect = el.getBoundingClientRect();

      if (internalDragRef.current?.timerId !== null && internalDragRef.current?.timerId !== undefined) {
        window.clearTimeout(internalDragRef.current.timerId);
      }

      const dragState = {
        appId,
        startX: e.clientX,
        startY: e.clientY,
        lastClientX: e.clientX,
        lastClientY: e.clientY,
        pointerOffsetX: e.clientX - rect.left,
        pointerOffsetY: e.clientY - rect.top,
        translateX: 0,
        translateY: 0,
        active: false,
        changed: false,
        timerId: null as number | null,
      };

      dragState.timerId = window.setTimeout(() => {
        if (internalDragRef.current !== dragState) return;
        dragState.active = true;
        dragState.timerId = null;
        suppressNextClickRef.current = true;
        setHoveredAppId(null);
        setContextMenu(null);
        setInternalDragAppId(appId);
        document.body.style.cursor = "grabbing";
        syncInternalDragTransform();
      }, LONG_PRESS_MS);

      internalDragRef.current = dragState;
    },
    [syncInternalDragTransform]
  );

  useEffect(() => {
    const finishInternalDrag = () => {
      const state = internalDragRef.current;
      if (!state) return;
      if (state.timerId !== null) {
        window.clearTimeout(state.timerId);
      }
      const el = appSlotRefs.current.get(state.appId);
      if (el) {
        el.style.transform = "";
      }
      const wasActive = state.active;
      const wasChanged = state.changed;
      internalDragRef.current = null;
      document.body.style.cursor = "";
      if (wasActive) {
        setInternalDragAppId(null);
        if (wasChanged) {
          void persistConfig(configRef.current);
        }
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 80);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const state = internalDragRef.current;
      if (!state) return;

      state.lastClientX = e.clientX;
      state.lastClientY = e.clientY;

      if (!state.active) {
        const dist = Math.hypot(
          e.clientX - state.startX,
          e.clientY - state.startY
        );
        if (dist > 6 && state.timerId !== null) {
          window.clearTimeout(state.timerId);
          internalDragRef.current = null;
        }
        return;
      }

      syncInternalDragTransform();

      const apps = configRef.current.apps;
      const currentIdx = apps.findIndex((a) => a.id === state.appId);
      if (currentIdx < 0) return;

      let targetIdx = currentIdx;
      if (isFreeWindowRef.current) {
        for (let i = 0; i < apps.length; i += 1) {
          if (i === currentIdx) continue;
          const el = appSlotRefs.current.get(apps[i].id);
          if (!el) continue;
          const rect = el.getBoundingClientRect();
          if (
            e.clientX >= rect.left &&
            e.clientX <= rect.right &&
            e.clientY >= rect.top &&
            e.clientY <= rect.bottom
          ) {
            targetIdx = i;
            break;
          }
        }
      } else {
        const vertical = isVerticalRef.current;
        const cursor = vertical ? e.clientY : e.clientX;
        for (let i = 0; i < currentIdx; i += 1) {
          const el = appSlotRefs.current.get(apps[i].id);
          if (!el) continue;
          const rect = el.getBoundingClientRect();
          const mid = vertical
            ? rect.top + rect.height / 2
            : rect.left + rect.width / 2;
          if (cursor < mid) {
            targetIdx = i;
            break;
          }
        }
        if (targetIdx === currentIdx) {
          for (let i = apps.length - 1; i > currentIdx; i -= 1) {
            const el = appSlotRefs.current.get(apps[i].id);
            if (!el) continue;
            const rect = el.getBoundingClientRect();
            const mid = vertical
              ? rect.top + rect.height / 2
              : rect.left + rect.width / 2;
            if (cursor > mid) {
              targetIdx = i;
              break;
            }
          }
        }
      }

      if (targetIdx !== currentIdx) {
        const nextApps = [...apps];
        const [moved] = nextApps.splice(currentIdx, 1);
        nextApps.splice(targetIdx, 0, moved);
        const nextConfig = { ...configRef.current, apps: nextApps };
        configRef.current = nextConfig;
        state.changed = true;
        setConfig(nextConfig);
      }
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", finishInternalDrag);
    window.addEventListener("pointercancel", finishInternalDrag);
    window.addEventListener("blur", finishInternalDrag);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", finishInternalDrag);
      window.removeEventListener("pointercancel", finishInternalDrag);
      window.removeEventListener("blur", finishInternalDrag);
      document.body.style.cursor = "";
    };
  }, [persistConfig, syncInternalDragTransform]);

  const dockBg = hexToRgba(config.backgroundColor, config.backgroundOpacity);
  const dockBorder = hexToRgba(config.borderColor, config.borderOpacity);
  const hoverBorderRgba = hexToRgba(
    config.hoverBorderColor,
    config.hoverBorderOpacity ?? 1
  );

  const handleResizeStart = (
    e: React.PointerEvent<HTMLDivElement>,
    direction: "East" | "South" | "SouthEast"
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    if (isResizingFreeRef.current) return;

    const cfg = configRef.current;
    const itemCount =
      cfg.apps.length +
      (cfg.showAddButton ? 1 : 0) +
      (cfg.apps.length === 0 && !cfg.showAddButton ? 1 : 0);

    isResizingFreeRef.current = true;
    suppressMoveSaveRef.current = true;
    setIsResizingFree(true);
    document.body.style.userSelect = "none";
    document.body.style.cursor =
      direction === "East"
        ? "ew-resize"
        : direction === "South"
          ? "ns-resize"
          : "nwse-resize";

    // Native (Rust) side tracks the global cursor and resizes the window smoothly,
    // so the drag never "loses" the edge even when the cursor leaves the window.
    invoke("start_free_resize", {
      direction,
      iconSize: cfg.iconSize,
      iconGap: cfg.iconGap,
      dockPadding: cfg.dockPadding,
      borderWidth: cfg.borderWidth,
      itemCount,
      extraW: EDGE_PAD * 2,
      extraH: TOOLTIP_MARGIN_V + EDGE_PAD,
    }).catch((err) => {
      console.error("start_free_resize failed:", err);
      isResizingFreeRef.current = false;
      suppressMoveSaveRef.current = false;
      setIsResizingFree(false);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    });
  };

  useEffect(() => {
    let unlistenEnd: (() => void) | undefined;
    (async () => {
      unlistenEnd = await listen<{ width: number; height: number }>(
        "free-resize-end",
        (event) => {
          const { width, height } = event.payload;
          const latest = configRef.current;
          const dockW = Math.round(width - EDGE_PAD * 2);
          const dockH = Math.round(height - TOOLTIP_MARGIN_V - EDGE_PAD);
          isResizingFreeRef.current = false;
          document.body.style.userSelect = "";
          document.body.style.cursor = "";
          setIsResizingFree(false);
          void persistConfig({
            ...latest,
            floatingWidth: dockW,
            floatingHeight: dockH,
          }).finally(() => {
            window.setTimeout(() => {
              suppressMoveSaveRef.current = false;
            }, 250);
          });
        }
      );
    })();

    const stopResize = () => {
      if (isResizingFreeRef.current) {
        invoke("stop_free_resize").catch(() => {});
      }
    };
    window.addEventListener("pointerup", stopResize);

    return () => {
      unlistenEnd?.();
      window.removeEventListener("pointerup", stopResize);
    };
  }, [persistConfig]);

  const handleFitToIcons = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const itemCount = Math.max(
      1,
      config.apps.length + (config.showAddButton ? 1 : 0)
    );
    const currentDockW = Math.max(
      config.floatingWidth || 280,
      config.iconSize + config.dockPadding * 2 + config.borderWidth * 2
    );
    const innerW = Math.max(
      config.iconSize,
      currentDockW - config.dockPadding * 2 - config.borderWidth * 2
    );
    const maxCols = Math.max(
      1,
      Math.floor((innerW + config.iconGap) / (config.iconSize + config.iconGap))
    );
    const cols = Math.min(itemCount, maxCols);
    const rows = Math.max(1, Math.ceil(itemCount / cols));
    const fitW =
      cols * config.iconSize +
      Math.max(0, cols - 1) * config.iconGap +
      config.dockPadding * 2 +
      config.borderWidth * 2;
    const fitH =
      rows * config.iconSize +
      Math.max(0, rows - 1) * config.iconGap +
      config.dockPadding * 2 +
      config.borderWidth * 2;

    await persistConfig({
      ...config,
      floatingWidth: Math.round(fitW),
      floatingHeight: Math.round(fitH),
    });
  };

  const tooltipPositionClass = useMemo(() => {
    if (config.positionMode === "top") {
      return "top-full mt-2 left-1/2 -translate-x-1/2";
    }
    if (config.positionMode === "left" || (config.positionMode === "floating" && isVertical)) {
      return "left-full ml-2.5 top-1/2 -translate-y-1/2";
    }
    if (config.positionMode === "right") {
      return "right-full mr-2.5 top-1/2 -translate-y-1/2";
    }
    return "bottom-full mb-2 left-1/2 -translate-x-1/2";
  }, [config.positionMode, isVertical]);

  const justifyClass =
    config.alignment === "start"
      ? "justify-start"
      : config.alignment === "end"
      ? "justify-end"
      : "justify-center";

  const targetOpacity = 1;

  const hiddenByAutoHide = autoHideActive && isAutoHidden;
  const motionEnabled = config.autoHideMotionEnabled ?? true;
  const motionType = config.autoHideMotion ?? "easing";

  const hideOffsets = useMemo(() => {
    switch (config.positionMode) {
      case "top":
        return { tx: "0px", ty: "-135%", otx: "0px", oty: "10px", isVert: true };
      case "left":
        return { tx: "-135%", ty: "0px", otx: "10px", oty: "0px", isVert: false };
      case "right":
        return { tx: "135%", ty: "0px", otx: "-10px", oty: "0px", isVert: false };
      default:
        return { tx: "0px", ty: "135%", otx: "0px", oty: "-10px", isVert: true };
    }
  }, [config.positionMode]);

  const dockMotionClass = useMemo(() => {
    if (!autoHideActive || !motionEnabled) {
      return "transition-opacity duration-200";
    }
    if (motionType === "spring") {
      return hiddenByAutoHide
        ? "dock-autohide-spring-out"
        : "dock-autohide-spring-in";
    }
    if (motionType === "pop") {
      if (!hasAutoHideToggledRef.current) return "transition-opacity duration-200";
      return hiddenByAutoHide ? "dock-autohide-pop-out" : "dock-autohide-pop-in";
    }
    if (motionType === "mickey") {
      if (!hasAutoHideToggledRef.current) return "transition-opacity duration-200";
      if (hideOffsets.isVert) {
        return hiddenByAutoHide
          ? "dock-autohide-mickey-out-v"
          : "dock-autohide-mickey-in-v";
      }
      return hiddenByAutoHide
        ? "dock-autohide-mickey-out-h"
        : "dock-autohide-mickey-in-h";
    }
    return hiddenByAutoHide
      ? "dock-autohide-easing-out"
      : "dock-autohide-easing-in";
  }, [autoHideActive, motionEnabled, motionType, hiddenByAutoHide, hideOffsets.isVert]);

  const useKeyframeAnim =
    autoHideActive &&
    motionEnabled &&
    hasAutoHideToggledRef.current &&
    (motionType === "pop" || motionType === "mickey");

  const dockTransformStyle = hiddenByAutoHide
    ? motionType === "pop" && motionEnabled
      ? "translate3d(0, 0, 0) scale(0.5)"
      : `translate3d(${hideOffsets.tx}, ${hideOffsets.ty}, 0)`
    : "translate3d(0, 0, 0)";

  return (
    <div
      className="w-full h-full flex items-start justify-start relative"
      style={{
        paddingTop: layoutMetrics.padTop,
        paddingBottom: layoutMetrics.padBottom,
        paddingLeft: layoutMetrics.padLeft,
        paddingRight: layoutMetrics.padRight,
      }}
      onClick={() => setContextMenu(null)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => e.preventDefault()}
    >
      {/* Main Dock Container */}
      <div
        key={useKeyframeAnim ? `dock-${autoHideAnimKey}` : "dock-static"}
        onDragOver={(e) => e.preventDefault()}
        onMouseEnter={() => {
          if (!hoveredDock) {
            setHoveredDock(true);
          }
        }}
        onMouseLeave={() => {
          setHoveredDock(false);
          setHoveredAppId(null);
        }}
        onMouseDown={handleFloatingDragStart}
        className={`relative flex ${
          isFreeWindow
            ? "flex-row flex-wrap justify-start content-start items-start"
            : `items-center ${justifyClass} ${isVertical ? "flex-col" : "flex-row"}`
        } ${dockMotionClass} ${
          config.positionMode === "floating" ? "cursor-grab active:cursor-grabbing" : ""
        } ${hiddenByAutoHide ? "pointer-events-none" : ""}`}
        style={{
          width: isFreeWindow ? `${layoutMetrics.dockW}px` : undefined,
          height: isFreeWindow ? `${layoutMetrics.dockH}px` : undefined,
          backgroundColor: dockBg,
          backdropFilter: config.backdropBlur ? "blur(18px) saturate(160%)" : "none",
          WebkitBackdropFilter: config.backdropBlur
            ? "blur(18px) saturate(160%)"
            : "none",
          border: `${config.borderWidth}px solid ${
            isDragOverExternal ? hoverBorderRgba : dockBorder
          }`,
          borderRadius: `${config.borderRadius}px`,
          padding: `${config.dockPadding}px`,
          gap: `${config.iconGap}px`,
          boxShadow: isDragOverExternal
            ? `0 0 0 2px ${hoverBorderRgba}`
            : "none",
          opacity: hiddenByAutoHide ? 0 : targetOpacity,
          transform: useKeyframeAnim ? undefined : dockTransformStyle,
          ["--hide-tx" as string]: hideOffsets.tx,
          ["--hide-ty" as string]: hideOffsets.ty,
          ["--overshoot-tx" as string]: hideOffsets.otx,
          ["--overshoot-ty" as string]: hideOffsets.oty,
          ["--dock-target-opacity" as string]: String(targetOpacity),
          ["--dock-show-ms" as string]: `${config.autoHideShowDurationMs ?? 1000}ms`,
          ["--dock-hide-ms" as string]: `${config.autoHideHideDurationMs ?? 1000}ms`,
        }}
      >
        {/* Floating drag grip indicator */}
        {config.positionMode === "floating" && !isFreeWindow && (
          <div
            className={`flex items-center justify-center text-white/40 hover:text-white/80 transition-opacity ${
              isVertical ? "w-full h-3.5" : "h-full w-3.5"
            }`}
            title={t.dragToMove}
          >
            <GripVertical
              size={13}
              className={isVertical ? "rotate-90" : ""}
            />
          </div>
        )}

        {/* Registered Apps + Live External Drop Gap Indicator */}
        {config.apps.map((app, index) => {
          const isInternalDragging = internalDragAppId === app.id;
          const isHovered =
            isWindowFocused && !internalDragAppId && hoveredAppId === app.id;
          const exists = pathExistsMap[app.id] ?? true;
          const showIndicatorBefore =
            isDragOverExternal &&
            externalDropIndex === index &&
            config.apps.length > 0;
          const showIndicatorAfter =
            isDragOverExternal &&
            externalDropIndex === config.apps.length &&
            index === config.apps.length - 1;

          const shiftAmount =
            isDragOverExternal && externalDropIndex !== null
              ? getExternalShiftForIndex(index, externalDropIndex, config.iconSize)
              : 0;

          const shiftTransform =
            shiftAmount === 0
              ? ""
              : isFreeWindow
                ? `translate3d(${shiftAmount * 0.5}px, 0, 0)`
                : isVertical
                  ? `translate3d(0, ${shiftAmount}px, 0)`
                  : `translate3d(${shiftAmount}px, 0, 0)`;

          const iconTransform = isInternalDragging
            ? undefined
            : shiftTransform
              ? `${shiftTransform}${isHovered ? " scale(1.06)" : ""}`
              : isHovered
                ? "scale(1.06)"
                : "scale(1)";

          const indicatorOffset = Math.max(
            4,
            Math.round(config.iconGap / 2 + Math.abs(shiftAmount) * 0.5)
          );

          return (
            <div
              key={app.id}
              ref={(el) => {
                if (el) {
                  appSlotRefs.current.set(app.id, el);
                } else {
                  appSlotRefs.current.delete(app.id);
                }
              }}
              data-no-drag="true"
              onPointerDown={(e) => handleAppPointerDown(e, app.id)}
              onMouseEnter={() => {
                if (isWindowFocusedRef.current && !internalDragAppId) {
                  setHoveredAppId(app.id);
                }
              }}
              onMouseLeave={() =>
                setHoveredAppId((prev) => (prev === app.id ? null : prev))
              }
              onClick={() => handleLaunchApp(app)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (internalDragAppId) return;
                setContextMenu({
                  app,
                  x: e.clientX,
                  y: e.clientY,
                });
              }}
              className={`relative flex items-center justify-center shrink-0 select-none ${
                isInternalDragging
                  ? "z-30 cursor-grabbing shadow-xl"
                  : "cursor-pointer transition-transform duration-150 ease-out active:scale-95"
              }`}
              style={{
                width: `${config.iconSize}px`,
                height: `${config.iconSize}px`,
                borderRadius: `${Math.max(8, Math.round(config.iconSize * 0.22))}px`,
                outline:
                  isInternalDragging || isHovered
                    ? `${Math.max(2, config.hoverBorderWidth)}px solid ${hoverBorderRgba}`
                    : "0px solid transparent",
                outlineOffset: "2px",
                transform: iconTransform,
              }}
            >
              {/* External drop insertion indicator BEFORE this icon */}
              {showIndicatorBefore && (
                <div
                  className="pointer-events-none absolute z-40 flex items-center justify-center"
                  style={
                    isVertical && !isFreeWindow
                      ? {
                          left: 0,
                          right: 0,
                          top: `-${indicatorOffset}px`,
                          height: "4px",
                          transform: "translateY(-50%)",
                        }
                      : {
                          top: 0,
                          bottom: 0,
                          left: `-${indicatorOffset}px`,
                          width: "4px",
                          transform: "translateX(-50%)",
                        }
                  }
                >
                  <div
                    className="rounded-full"
                    style={{
                      width: isVertical && !isFreeWindow ? "100%" : "3px",
                      height: isVertical && !isFreeWindow ? "3px" : "100%",
                      backgroundColor: hoverBorderRgba,
                      boxShadow: `0 0 8px ${hoverBorderRgba}`,
                    }}
                  />
                  <div
                    className="absolute flex h-4 w-4 items-center justify-center rounded-full text-zinc-950 shadow"
                    style={{ backgroundColor: hoverBorderRgba }}
                  >
                    <Plus size={11} strokeWidth={3} />
                  </div>
                </div>
              )}

              {/* External drop insertion indicator AFTER last icon */}
              {showIndicatorAfter && (
                <div
                  className="pointer-events-none absolute z-40 flex items-center justify-center"
                  style={
                    isVertical && !isFreeWindow
                      ? {
                          left: 0,
                          right: 0,
                          bottom: `-${indicatorOffset}px`,
                          height: "4px",
                          transform: "translateY(50%)",
                        }
                      : {
                          top: 0,
                          bottom: 0,
                          right: `-${indicatorOffset}px`,
                          width: "4px",
                          transform: "translateX(50%)",
                        }
                  }
                >
                  <div
                    className="rounded-full"
                    style={{
                      width: isVertical && !isFreeWindow ? "100%" : "3px",
                      height: isVertical && !isFreeWindow ? "3px" : "100%",
                      backgroundColor: hoverBorderRgba,
                      boxShadow: `0 0 8px ${hoverBorderRgba}`,
                    }}
                  />
                  <div
                    className="absolute flex h-4 w-4 items-center justify-center rounded-full text-zinc-950 shadow"
                    style={{ backgroundColor: hoverBorderRgba }}
                  >
                    <Plus size={11} strokeWidth={3} />
                  </div>
                </div>
              )}

              {app.iconDataUrl ? (
                <img
                  src={app.iconDataUrl}
                  alt={app.name}
                  draggable={false}
                  className={`w-full h-full object-contain pointer-events-none select-none transition-opacity ${
                    exists ? "opacity-100" : "opacity-40 grayscale"
                  }`}
                  style={{
                    borderRadius: `${Math.max(6, Math.round(config.iconSize * 0.2))}px`,
                  }}
                />
              ) : (
                <div
                  className={`w-full h-full flex items-center justify-center bg-white/10 text-white/80 ${
                    exists ? "" : "opacity-40 grayscale"
                  }`}
                  style={{
                    borderRadius: `${Math.max(6, Math.round(config.iconSize * 0.2))}px`,
                  }}
                >
                  <AppWindow size={Math.round(config.iconSize * 0.55)} />
                </div>
              )}

              {/* Disconnected path badge or Running app indicator */}
              {!exists ? (
                <span
                  className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-400 border border-zinc-900"
                  title={t.pathMissing}
                />
              ) : (
                runningMap[app.id] && (
                  <span
                    className="absolute -bottom-0.5 -right-0.5 flex items-center justify-center rounded-full bg-emerald-500 border border-zinc-950 shadow-sm pointer-events-none"
                    style={{
                      width: `${Math.max(11, Math.min(15, Math.round(config.iconSize * 0.28)))}px`,
                      height: `${Math.max(11, Math.min(15, Math.round(config.iconSize * 0.28)))}px`,
                    }}
                    title={t.runningApp}
                  >
                    <Play
                      size={Math.max(6, Math.min(8, Math.round(config.iconSize * 0.14)))}
                      className="text-white fill-white ml-[1px]"
                    />
                  </span>
                )
              )}

              {/* Hover Tooltip */}
              {isHovered && (
                <div
                  className={`absolute z-50 pointer-events-none whitespace-nowrap px-2.5 py-1 rounded-md text-[11px] font-medium text-white bg-zinc-900/95 border border-white/15 shadow-lg ${tooltipPositionClass}`}
                >
                  {app.name}
                  {!exists && (
                    <span className="ml-1 text-amber-300">{t.pathMissingTag}</span>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* Add (+) Button */}
        {config.showAddButton && (
          <button
            type="button"
            data-no-drag="true"
            onClick={handleAddAppsClick}
            onMouseEnter={() => {
              if (isWindowFocusedRef.current) setHoveredAppId("__add__");
            }}
            onMouseLeave={() =>
              setHoveredAppId((prev) => (prev === "__add__" ? null : prev))
            }
            className={`relative flex items-center justify-center shrink-0 cursor-pointer bg-white/10 text-white/75 transition-all duration-150 active:scale-95 ${
              isWindowFocused ? "hover:bg-white/20 hover:text-white" : ""
            }`}
            style={{
              width: `${config.iconSize}px`,
              height: `${config.iconSize}px`,
              borderRadius: `${Math.max(8, Math.round(config.iconSize * 0.22))}px`,
              outline:
                isWindowFocused && hoveredAppId === "__add__"
                  ? `${config.hoverBorderWidth}px solid ${hoverBorderRgba}`
                  : "0px solid transparent",
              outlineOffset: "2px",
            }}
          >
            <Plus size={Math.max(16, Math.round(config.iconSize * 0.45))} />
            {isWindowFocused && hoveredAppId === "__add__" && (
              <div
                className={`absolute z-50 pointer-events-none whitespace-nowrap px-2.5 py-1 rounded-md text-[11px] font-medium text-white bg-zinc-900/95 border border-white/15 shadow-lg ${tooltipPositionClass}`}
              >
                {t.addApp}
              </div>
            )}
          </button>
        )}

        {/* Empty placeholder if add button is hidden and no apps */}
        {config.apps.length === 0 && !config.showAddButton && (
          <div
            className="flex items-center justify-center shrink-0 border border-dashed border-white/25 bg-white/5"
            title={t.dragAppsHere}
            style={{
              width: `${config.iconSize}px`,
              height: `${config.iconSize}px`,
              borderRadius: `${Math.max(8, Math.round(config.iconSize * 0.22))}px`,
            }}
          />
        )}

        {/* Free-window resize handles (right, bottom, bottom-right corner) */}
        {isFreeWindow && (
          <>
            <div
              data-no-drag="true"
              onPointerDown={(e) => handleResizeStart(e, "East")}
              className="absolute top-2 bottom-4 right-0 w-2 z-30 cursor-ew-resize"
            />
            <div
              data-no-drag="true"
              onPointerDown={(e) => handleResizeStart(e, "South")}
              className="absolute left-2 right-4 bottom-0 h-2 z-30 cursor-ns-resize"
            />
            <div
              data-no-drag="true"
              onPointerDown={(e) => handleResizeStart(e, "SouthEast")}
              className={`absolute right-0 bottom-0 w-4 h-4 z-30 cursor-nwse-resize flex items-end justify-end p-1 transition-opacity duration-150 ${
                (isWindowFocused && hoveredDock) || isResizingFree ? "opacity-90" : "opacity-45"
              }`}
            >
              <svg width="8" height="8" viewBox="0 0 8 8" className="text-white/85 pointer-events-none">
                <path
                  d="M7 1L1 7M7 4.5L4.5 7"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          </>
        )}

        {/* Corner Fit + Settings Buttons (visible on Dock hover) */}
        <div
          className={`absolute -top-1.5 -right-1.5 flex items-center gap-1 transition-all duration-150 ${
            isWindowFocused && hoveredDock ? "opacity-100 scale-100" : "opacity-0 scale-75 pointer-events-none"
          }`}
        >
          {isFreeWindow && (
            <button
              type="button"
              data-no-drag="true"
              title={t.fitToIcons}
              onClick={handleFitToIcons}
              className="w-5 h-5 rounded-full flex items-center justify-center bg-zinc-800/95 hover:bg-sky-500 text-white/80 hover:text-white border border-white/20 shadow-md cursor-pointer transition-colors"
            >
              <Minimize2 size={10} />
            </button>
          )}
          <button
            type="button"
            data-no-drag="true"
            title={t.dockSettings}
            onClick={(e) => {
              e.stopPropagation();
              invoke("open_settings_window").catch(console.error);
            }}
            className="w-5 h-5 rounded-full flex items-center justify-center bg-zinc-800/95 hover:bg-sky-500 text-white/80 hover:text-white border border-white/20 shadow-md cursor-pointer transition-colors"
          >
            <Settings size={11} />
          </button>
        </div>
      </div>

      {/* Right-click Context Menu */}
      {contextMenu && contextMenuPos && (
        <div
          data-no-drag="true"
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-40 py-1 rounded-xl bg-zinc-900/95 border border-white/15 shadow-2xl text-xs text-zinc-100 backdrop-blur-md"
          style={{ left: contextMenuPos.left, top: contextMenuPos.top }}
        >
          <button
            type="button"
            onClick={() => handleLaunchApp(contextMenu.app)}
            className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-white/10 text-left cursor-pointer"
          >
            <Play size={12} /> {t.launch}
          </button>
          <button
            type="button"
            onClick={() => {
              invoke("reveal_in_folder", { path: contextMenu.app.path }).catch(
                console.error
              );
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-white/10 text-left cursor-pointer"
          >
            <FolderOpen size={12} /> {t.revealInFolder}
          </button>
          <button
            type="button"
            onClick={() => handleChangeCustomIcon(contextMenu.app)}
            className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-white/10 text-left cursor-pointer"
          >
            <ImageIcon size={12} /> {t.changeIcon}
          </button>
          <div className="my-1 border-t border-white/10" />
          <button
            type="button"
            onClick={() => handleRemoveApp(contextMenu.app.id)}
            className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-red-500/20 text-red-400 text-left cursor-pointer"
          >
            <Trash2 size={12} /> {t.removeFromDock}
          </button>
        </div>
      )}
    </div>
  );
}
