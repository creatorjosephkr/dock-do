import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
const EDGE_PAD = 8;

export function DockView() {
  const t = useStrings();
  const [config, setConfig] = useState<DockConfig>(DEFAULT_CONFIG);
  const [loaded, setLoaded] = useState(false);
  const [hoveredDock, setHoveredDock] = useState(false);
  const [hoveredAppId, setHoveredAppId] = useState<string | null>(null);
  const [isDragOverExternal, setIsDragOverExternal] = useState(false);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [pathExistsMap, setPathExistsMap] = useState<Record<string, boolean>>({});
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const configRef = useRef<DockConfig>(DEFAULT_CONFIG);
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
    let unlistenHover: (() => void) | undefined;
    let unlistenDragDrop: (() => void) | undefined;
    let unlistenMoved: (() => void) | undefined;
    let unlistenResized: (() => void) | undefined;

    (async () => {
      try {
        const cfg = await invoke<DockConfig>("load_config");
        setConfig(cfg);
        setLoaded(true);
        checkPaths(cfg.apps);
      } catch (err) {
        console.error("Failed to load config:", err);
        setLoaded(true);
      }

      void checkForUpdates().then((updateInfo) => {
        if (updateInfo) {
          void invoke("open_update_window", { updateInfo }).catch(() => {});
        }
      });

      unlistenConfig = await listen<DockConfig>("config-updated", (event) => {
        setConfig(event.payload);
        checkPaths(event.payload.apps);
      });

      unlistenPreview = await listen<DockConfig>("config-preview", (event) => {
        setConfig(event.payload);
        checkPaths(event.payload.apps);
      });

      unlistenHover = await listen<boolean>("dock-hover-state", (event) => {
        setHoveredDock(event.payload);
        if (!event.payload) {
          setHoveredAppId(null);
        }
      });

      const appWin = getCurrentWindow();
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

      unlistenResized = await appWin.onResized(({ payload }) => {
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
        } else if (payload.type === "leave") {
          setIsDragOverExternal(false);
        } else if (payload.type === "drop") {
          setIsDragOverExternal(false);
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
            const next = { ...current, apps: [...current.apps, ...added] };
            await persistConfig(next);
            checkPaths(next.apps);
          }
        }
      });
    })();

    const onFocus = () => checkPaths(configRef.current.apps);
    window.addEventListener("focus", onFocus);

    return () => {
      unlistenConfig?.();
      unlistenPreview?.();
      unlistenHover?.();
      unlistenDragDrop?.();
      unlistenMoved?.();
      unlistenResized?.();
      if (moveSaveTimerRef.current !== null) {
        window.clearTimeout(moveSaveTimerRef.current);
      }
      if (resizeSaveTimerRef.current !== null) {
        window.clearTimeout(resizeSaveTimerRef.current);
      }
      window.removeEventListener("focus", onFocus);
    };
  }, [checkPaths, persistConfig]);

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

    // Reserve extra space if context menu is open
    const ctxW = contextMenu ? 190 : 0;
    const ctxH = contextMenu ? 170 : 0;

    return {
      dockW,
      dockH,
      padTop,
      padBottom,
      padLeft,
      padRight,
      winW: Math.max(dockW + padLeft + padRight, ctxW),
      winH: Math.max(dockH + padTop + padBottom, ctxH),
    };
  }, [config, isVertical, isFreeWindow, contextMenu]);

  useEffect(() => {
    if (!loaded) return;
    getCurrentWindow()
      .setAlwaysOnTop(config.alwaysOnTop)
      .catch(() => {});
  }, [loaded, config.alwaysOnTop]);

  useEffect(() => {
    if (!loaded) return;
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
      dockInset: [
        layoutMetrics.padLeft,
        layoutMetrics.padTop,
        layoutMetrics.dockW,
        layoutMetrics.dockH,
      ],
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
    setContextMenu(null);
    try {
      await invoke("launch_app", { path: app.path });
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

  const handleReorderDrop = async (targetIdx: number) => {
    if (draggedIndex === null || draggedIndex === targetIdx) {
      setDraggedIndex(null);
      return;
    }
    const items = [...config.apps];
    const [moved] = items.splice(draggedIndex, 1);
    items.splice(targetIdx, 0, moved);
    setDraggedIndex(null);
    await persistConfig({ ...config, apps: items });
  };

  const dockBg = hexToRgba(config.backgroundColor, config.backgroundOpacity);
  const dockBorder = hexToRgba(config.borderColor, config.borderOpacity);
  const hoverBorderRgba = hexToRgba(
    config.hoverBorderColor,
    config.hoverBorderOpacity ?? 1
  );

  const handleResizeStart = async (
    e: React.MouseEvent,
    direction: "East" | "South" | "SouthEast"
  ) => {
    e.stopPropagation();
    e.preventDefault();
    try {
      await getCurrentWindow().startResizeDragging(direction);
    } catch {
      // ignore
    }
  };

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
        onDragOver={(e) => e.preventDefault()}
        onMouseEnter={() => {
          if (!hoveredDock) {
            setHoveredDock(true);
            if (!config.alwaysOnTop) {
              getCurrentWindow()
                .setAlwaysOnTop(true)
                .catch(() => {});
            }
            invoke("activate_dock_window").catch(() => {});
          }
        }}
        onMouseLeave={() => {
          setHoveredDock(false);
          setHoveredAppId(null);
          if (!config.alwaysOnTop && !contextMenu) {
            getCurrentWindow()
              .setAlwaysOnTop(false)
              .catch(() => {});
          }
        }}
        onMouseDown={handleFloatingDragStart}
        className={`relative flex ${
          isFreeWindow
            ? "flex-row flex-wrap justify-start content-start items-start"
            : `items-center ${justifyClass} ${isVertical ? "flex-col" : "flex-row"}`
        } transition-shadow duration-200 ${
          config.positionMode === "floating" ? "cursor-grab active:cursor-grabbing" : ""
        }`}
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

        {/* Registered Apps */}
        {config.apps.map((app, index) => {
          const isHovered = hoveredAppId === app.id;
          const exists = pathExistsMap[app.id] ?? true;

          return (
            <div
              key={app.id}
              data-no-drag="true"
              draggable
              onDragStart={() => setDraggedIndex(index)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => handleReorderDrop(index)}
              onDragEnd={() => setDraggedIndex(null)}
              onMouseEnter={() => setHoveredAppId(app.id)}
              onMouseLeave={() => setHoveredAppId((prev) => (prev === app.id ? null : prev))}
              onClick={() => handleLaunchApp(app)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setContextMenu({
                  app,
                  x: Math.min(e.clientX, layoutMetrics.winW - 165),
                  y: Math.min(e.clientY, layoutMetrics.winH - 155),
                });
              }}
              className="relative flex items-center justify-center shrink-0 cursor-pointer transition-transform duration-150 ease-out active:scale-95"
              style={{
                width: `${config.iconSize}px`,
                height: `${config.iconSize}px`,
                borderRadius: `${Math.max(8, Math.round(config.iconSize * 0.22))}px`,
                outline: isHovered
                  ? `${config.hoverBorderWidth}px solid ${hoverBorderRgba}`
                  : "0px solid transparent",
                outlineOffset: "2px",
                transform: isHovered ? "scale(1.06)" : "scale(1)",
              }}
            >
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

              {/* Disconnected path badge */}
              {!exists && (
                <span
                  className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-400 border border-zinc-900"
                  title={t.pathMissing}
                />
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
            onMouseEnter={() => setHoveredAppId("__add__")}
            onMouseLeave={() =>
              setHoveredAppId((prev) => (prev === "__add__" ? null : prev))
            }
            className="relative flex items-center justify-center shrink-0 cursor-pointer bg-white/10 hover:bg-white/20 text-white/75 hover:text-white transition-all duration-150 active:scale-95"
            style={{
              width: `${config.iconSize}px`,
              height: `${config.iconSize}px`,
              borderRadius: `${Math.max(8, Math.round(config.iconSize * 0.22))}px`,
              outline:
                hoveredAppId === "__add__"
                  ? `${config.hoverBorderWidth}px solid ${hoverBorderRgba}`
                  : "0px solid transparent",
              outlineOffset: "2px",
            }}
          >
            <Plus size={Math.max(16, Math.round(config.iconSize * 0.45))} />
            {hoveredAppId === "__add__" && (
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
              onMouseDown={(e) => handleResizeStart(e, "East")}
              className="absolute top-2 bottom-3 right-0 w-1.5 cursor-ew-resize"
            />
            <div
              data-no-drag="true"
              onMouseDown={(e) => handleResizeStart(e, "South")}
              className="absolute left-2 right-3 bottom-0 h-1.5 cursor-ns-resize"
            />
            <div
              data-no-drag="true"
              onMouseDown={(e) => handleResizeStart(e, "SouthEast")}
              className={`absolute right-0.5 bottom-0.5 w-3.5 h-3.5 cursor-nwse-resize flex items-end justify-end p-0.5 transition-opacity duration-150 ${
                hoveredDock ? "opacity-75" : "opacity-0"
              }`}
            >
              <svg width="8" height="8" viewBox="0 0 8 8" className="text-white/80">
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
            hoveredDock ? "opacity-100 scale-100" : "opacity-0 scale-75 pointer-events-none"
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
      {contextMenu && (
        <div
          data-no-drag="true"
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-40 py-1 rounded-xl bg-zinc-900/95 border border-white/15 shadow-2xl text-xs text-zinc-100 backdrop-blur-md"
          style={{ left: contextMenu.x, top: contextMenu.y }}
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
