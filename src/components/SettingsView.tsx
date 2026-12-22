import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  AppWindow,
  ArrowDown,
  ArrowUp,
  Check,
  ExternalLink,
  FolderOpen,
  GripVertical,
  Image as ImageIcon,
  Layout,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Settings2,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import sponIcon from "../../spon/spon.svg";
import kakaobankImg from "../../spon/kakaobank.png";
import paypalImg from "../../spon/paypal.png";
import { useStrings } from "../i18n";
import {
  Alignment,
  DEFAULT_CONFIG,
  DockAppItem,
  DockConfig,
  MonitorInfo,
  Orientation,
  PositionMode,
} from "../types";

type TabKey = "layout" | "appearance" | "apps" | "system";

export function SettingsView() {
  const t = useStrings();
  const [config, setConfig] = useState<DockConfig>(DEFAULT_CONFIG);
  const [savedConfig, setSavedConfig] = useState<DockConfig>(DEFAULT_CONFIG);
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  const [tab, setTab] = useState<TabKey>("layout");
  const [autostartChecked, setAutostartChecked] = useState(false);
  const [savedAutostart, setSavedAutostart] = useState(false);
  const [autostartError, setAutostartError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [showUnsavedModal, setShowUnsavedModal] = useState(false);
  const [showSponsorModal, setShowSponsorModal] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [draggingAppId, setDraggingAppId] = useState<string | null>(null);
  const appsRef = useRef<DockAppItem[]>(DEFAULT_CONFIG.apps);
  const appItemRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const dragStateRef = useRef<{
    appId: string;
    startY: number;
    lastClientY: number;
    pointerOffsetInCard: number;
    translateY: number;
    active: boolean;
  } | null>(null);

  const PAYPAL_URL =
    "https://www.paypal.com/paypalme/tech1010?locale.x=ko_KR&country.x=KR";

  const isDirty = useMemo(() => {
    const strip = (c: DockConfig) => ({
      ...c,
      apps: c.apps.map(({ id, name, path, iconCacheFile }) => ({
        id,
        name,
        path,
        iconCacheFile: iconCacheFile ?? null,
      })),
    });
    return (
      JSON.stringify(strip(config)) !== JSON.stringify(strip(savedConfig)) ||
      autostartChecked !== savedAutostart
    );
  }, [config, savedConfig, autostartChecked, savedAutostart]);

  const isDirtyRef = useRef(false);
  const forceClosingRef = useRef(false);

  useEffect(() => {
    isDirtyRef.current = isDirty;
  }, [isDirty]);

  const positionOptions: { value: PositionMode; label: string }[] = [
    { value: "bottom", label: t.posBottom },
    { value: "top", label: t.posTop },
    { value: "left", label: t.posLeft },
    { value: "right", label: t.posRight },
    { value: "floating", label: t.posFloating },
  ];

  const alignmentOptions: { value: Alignment; label: string }[] = [
    { value: "start", label: t.alignStart },
    { value: "center", label: t.alignCenter },
    { value: "end", label: t.alignEnd },
  ];

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let unlistenClose: (() => void) | undefined;

    const refreshMonitors = async () => {
      try {
        const list = await invoke<MonitorInfo[]>("list_monitors");
        setMonitors(list);
      } catch {
        // ignore
      }
    };

    (async () => {
      try {
        const cfg = await invoke<DockConfig>("load_config");
        setConfig(cfg);
        setSavedConfig(cfg);
      } catch (e) {
        console.error(e);
      }

      await refreshMonitors();

      try {
        const enabled = await isEnabled();
        setAutostartChecked(enabled);
        setSavedAutostart(enabled);
      } catch {
        // dev mode fallback
      }

      unlisten = await listen<DockConfig>("config-updated", (event) => {
        setSavedConfig(event.payload);
        if (!isDirtyRef.current) {
          setConfig(event.payload);
        }
      });

      const win = getCurrentWindow();
      unlistenClose = await win.onCloseRequested((event) => {
        if (forceClosingRef.current) return;
        if (isDirtyRef.current) {
          event.preventDefault();
          setShowUnsavedModal(true);
        }
      });
    })();

    window.addEventListener("focus", refreshMonitors);

    return () => {
      unlisten?.();
      unlistenClose?.();
      window.removeEventListener("focus", refreshMonitors);
    };
  }, []);

  const updateConfig = useCallback((patch: Partial<DockConfig>) => {
    setJustSaved(false);
    setConfig((prev) => {
      const next = { ...prev, ...patch };
      emit("config-preview", next).catch(() => {});
      return next;
    });
  }, []);

  const handleSave = useCallback(async (): Promise<boolean> => {
    setAutostartError(null);
    try {
      if (autostartChecked !== savedAutostart) {
        if (autostartChecked) {
          await enable();
        } else {
          await disable();
        }
        setSavedAutostart(autostartChecked);
      }
      const next: DockConfig = { ...config, autostart: autostartChecked };
      await invoke("save_config", { config: next });
      setConfig(next);
      setSavedConfig(next);
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 1800);
      return true;
    } catch (err) {
      setAutostartError(`${t.autostartFailed}: ${String(err)}`);
      return false;
    }
  }, [autostartChecked, savedAutostart, config, t.autostartFailed]);

  const forceCloseWindow = useCallback(async () => {
    forceClosingRef.current = true;
    try {
      await invoke("close_settings_window");
    } catch {
      const win = getCurrentWindow();
      await win.destroy().catch(() => win.close().catch(() => {}));
    }
  }, []);

  const handleCloseClick = useCallback(async () => {
    if (isDirty) {
      setShowUnsavedModal(true);
    } else {
      await forceCloseWindow();
    }
  }, [isDirty, forceCloseWindow]);

  const handleToggleAutostart = (checked: boolean) => {
    setAutostartError(null);
    setJustSaved(false);
    setAutostartChecked(checked);
    setConfig((prev) => ({ ...prev, autostart: checked }));
  };

  const handleAddApps = async () => {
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
        await updateConfig({ apps: [...config.apps, ...added] });
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleRenameApp = async (id: string, name: string) => {
    const apps = config.apps.map((a) => (a.id === id ? { ...a, name } : a));
    await updateConfig({ apps });
  };

  const handleMoveApp = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= config.apps.length) return;
    const apps = [...config.apps];
    const [item] = apps.splice(index, 1);
    apps.splice(target, 0, item);
    updateConfig({ apps });
  };

  useEffect(() => {
    appsRef.current = config.apps;
  }, [config.apps]);

  const syncDraggedCardTransform = useCallback(() => {
    const state = dragStateRef.current;
    if (!state || !state.active) return;
    const el = appItemRefs.current.get(state.appId);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const baseTop = rect.top - state.translateY;
    const nextTranslateY =
      state.lastClientY - state.pointerOffsetInCard - baseTop;
    state.translateY = nextTranslateY;
    el.style.transform = `translate3d(0, ${nextTranslateY}px, 0)`;
  }, []);

  useLayoutEffect(() => {
    if (draggingAppId) {
      syncDraggedCardTransform();
    }
  }, [config.apps, draggingAppId, syncDraggedCardTransform]);

  const handleAppPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, appId: string) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, button, textarea, select, a")) {
        return;
      }
      const el = appItemRefs.current.get(appId);
      if (!el) return;
      const rect = el.getBoundingClientRect();

      dragStateRef.current = {
        appId,
        startY: e.clientY,
        lastClientY: e.clientY,
        pointerOffsetInCard: e.clientY - rect.top,
        translateY: 0,
        active: false,
      };
    },
    []
  );

  useEffect(() => {
    const finishDrag = () => {
      const state = dragStateRef.current;
      if (!state) return;
      const el = appItemRefs.current.get(state.appId);
      if (el) {
        el.style.transform = "";
      }
      dragStateRef.current = null;
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      setDraggingAppId(null);
    };

    const handlePointerMove = (e: PointerEvent) => {
      const state = dragStateRef.current;
      if (!state) return;

      state.lastClientY = e.clientY;

      if (!state.active) {
        if (Math.abs(e.clientY - state.startY) < 4) return;
        state.active = true;
        document.body.style.userSelect = "none";
        document.body.style.cursor = "grabbing";
        setDraggingAppId(state.appId);
      }

      syncDraggedCardTransform();

      const apps = appsRef.current;
      const currentIdx = apps.findIndex((a) => a.id === state.appId);
      if (currentIdx < 0) return;

      let targetIdx = currentIdx;
      for (let i = 0; i < currentIdx; i += 1) {
        const el = appItemRefs.current.get(apps[i].id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (e.clientY < rect.top + rect.height / 2) {
          targetIdx = i;
          break;
        }
      }

      if (targetIdx === currentIdx) {
        for (let i = apps.length - 1; i > currentIdx; i -= 1) {
          const el = appItemRefs.current.get(apps[i].id);
          if (!el) continue;
          const rect = el.getBoundingClientRect();
          if (e.clientY > rect.top + rect.height / 2) {
            targetIdx = i;
            break;
          }
        }
      }

      if (targetIdx !== currentIdx) {
        const nextApps = [...apps];
        const [moved] = nextApps.splice(currentIdx, 1);
        nextApps.splice(targetIdx, 0, moved);
        appsRef.current = nextApps;
        updateConfig({ apps: nextApps });
      }
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", finishDrag);
    window.addEventListener("pointercancel", finishDrag);
    window.addEventListener("blur", finishDrag);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", finishDrag);
      window.removeEventListener("pointercancel", finishDrag);
      window.removeEventListener("blur", finishDrag);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };
  }, [syncDraggedCardTransform, updateConfig]);

  const handleRemoveApp = async (id: string) => {
    await updateConfig({ apps: config.apps.filter((a) => a.id !== id) });
  };

  const handleChangeIcon = async (app: DockAppItem) => {
    try {
      const selected = await invoke<string | null>("pick_image_file", {
        title: t.pickIconTitle,
      });
      if (!selected) return;
      const [cacheFile, dataUrl] = await invoke<[string, string]>(
        "set_custom_icon",
        { appId: app.id, imagePath: selected }
      );
      const apps = config.apps.map((a) =>
        a.id === app.id
          ? { ...a, iconCacheFile: cacheFile, iconDataUrl: dataUrl }
          : a
      );
      await updateConfig({ apps });
    } catch (e) {
      console.error(e);
    }
  };

  const handleResetDefaults = async () => {
    await updateConfig({
      ...DEFAULT_CONFIG,
      apps: config.apps,
      autostart: autostartChecked,
    });
  };

  return (
    <div className="w-full h-full bg-zinc-950 text-zinc-100 flex flex-col overflow-hidden select-none">
      {/* Header */}
      <header className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-3 bg-zinc-900/80">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-zinc-800 border border-white/15 p-1 grid grid-cols-2 grid-rows-2 gap-0.5 shrink-0">
            <div className="rounded-[2px] bg-sky-400" />
            <div className="rounded-[2px] bg-zinc-200" />
            <div className="rounded-[2px] bg-zinc-400" />
            <div className="rounded-[2px] bg-transparent" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold tracking-tight truncate">
              {t.settingsTitle}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowPrivacyModal(true)}
            className="px-2 py-1.5 rounded-lg text-[11px] font-medium bg-zinc-800/90 hover:bg-zinc-700 text-zinc-300 border border-white/10 flex items-center gap-1 cursor-pointer transition-colors"
            title={t.privacyPolicy}
          >
            <ShieldCheck size={12} />
            <span className="whitespace-nowrap">{t.privacyPolicy}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowSponsorModal(true)}
            className="w-7 h-7 rounded-lg bg-zinc-800/90 hover:bg-zinc-700 border border-white/10 flex items-center justify-center cursor-pointer transition-colors"
            title={t.sponsor}
            aria-label={t.sponsor}
          >
            <img
              src={sponIcon}
              alt={t.sponsor}
              className="w-4 h-4 object-contain pointer-events-none"
            />
          </button>
          <button
            type="button"
            onClick={handleSave}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer transition-all shadow-sm ${
              justSaved
                ? "bg-emerald-500 text-zinc-950"
                : isDirty
                ? "bg-sky-500 hover:bg-sky-400 text-zinc-950 ring-2 ring-sky-400/30"
                : "bg-sky-500/80 hover:bg-sky-500 text-zinc-950"
            }`}
          >
            {justSaved ? <Check size={13} /> : <Save size={13} />}
            <span className="whitespace-nowrap">
              {justSaved ? t.savedNotice : t.saveSettings}
            </span>
          </button>
          <button
            type="button"
            onClick={handleCloseClick}
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-white/15 flex items-center gap-1 cursor-pointer transition-colors"
          >
            <X size={13} />
            <span className="whitespace-nowrap">{t.closeWindow}</span>
          </button>
        </div>
      </header>

      {/* Tabs */}
      <nav className="px-4 pt-3 pb-2 flex gap-1.5 border-b border-white/10 bg-zinc-950">
        {(
          [
            { key: "layout", label: t.tabLayout, icon: Layout },
            { key: "appearance", label: t.tabAppearance, icon: Palette },
            {
              key: "apps",
              label: `${t.tabApps} (${config.apps.length})`,
              icon: AppWindow,
            },
            { key: "system", label: t.tabSystem, icon: Settings2 },
          ] as const
        ).map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
              tab === key
                ? "bg-sky-500/20 text-sky-300 border border-sky-400/30"
                : "text-zinc-400 hover:text-zinc-200 hover:bg-white/5 border border-transparent"
            }`}
          >
            <Icon size={13} />
            {label}
          </button>
        ))}
      </nav>

      {/* Content */}
      <main className="flex-1 overflow-y-auto p-5 space-y-5">
        {tab === "layout" && (
          <>
            <Section title={t.secPosition}>
              <div className="grid grid-cols-3 gap-2">
                {positionOptions.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => updateConfig({ positionMode: opt.value })}
                    className={`py-2 px-3 rounded-lg text-xs font-medium border cursor-pointer transition-all ${
                      config.positionMode === opt.value
                        ? "bg-sky-500/20 border-sky-400 text-sky-200"
                        : "bg-zinc-900 border-white/10 text-zinc-300 hover:border-white/25"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {monitors.length >= 2 && (
                <div className="mt-3 pt-3 border-t border-white/10 space-y-2">
                  <span className="text-xs text-zinc-300 block">
                    {t.targetMonitor}
                  </span>
                  <div className="grid grid-cols-1 gap-1.5">
                    {monitors.map((mon, idx) => {
                      const isSelected = config.targetMonitor
                        ? config.targetMonitor === mon.id
                        : mon.isPrimary;
                      return (
                        <button
                          key={mon.id}
                          type="button"
                          onClick={async () => {
                            try {
                              const [nx, ny] = await invoke<[number, number]>(
                                "move_dock_to_monitor",
                                {
                                  targetMonitor: mon.id,
                                  positionMode: config.positionMode,
                                  alignment: config.alignment,
                                  edgeOffset: config.edgeOffset,
                                }
                              );
                              updateConfig({
                                targetMonitor: mon.id,
                                floatingX: nx,
                                floatingY: ny,
                              });
                            } catch {
                              updateConfig({ targetMonitor: mon.id });
                            }
                          }}
                          className={`px-3 py-2 rounded-lg text-xs border flex items-center justify-between cursor-pointer transition-all ${
                            isSelected
                              ? "bg-sky-500/20 border-sky-400 text-sky-200"
                              : "bg-zinc-900 border-white/10 text-zinc-300 hover:border-white/25"
                          }`}
                        >
                          <span className="truncate font-medium">
                            {idx + 1}. {mon.name}
                          </span>
                          <span className="flex items-center gap-1.5 shrink-0 ml-2 text-[10px] text-zinc-400">
                            <span>
                              {mon.width}×{mon.height}
                            </span>
                            {mon.isPrimary && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 font-medium">
                                {t.primaryBadge}
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {config.positionMode === "floating" && (
                <div className="mt-3 pt-3 border-t border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-zinc-300">
                      {t.floatingDirection}
                    </span>
                    <div className="flex gap-1.5">
                      {(
                        [
                          { value: "horizontal", label: t.horizontal },
                          { value: "vertical", label: t.vertical },
                          { value: "free", label: t.freeWindow },
                        ] as { value: Orientation; label: string }[]
                      ).map((o) => (
                        <button
                          key={o.value}
                          type="button"
                          onClick={() =>
                            updateConfig({ floatingOrientation: o.value })
                          }
                          className={`px-2.5 py-1 rounded-md text-xs border cursor-pointer ${
                            config.floatingOrientation === o.value
                              ? "bg-sky-500/20 border-sky-400 text-sky-200"
                              : "bg-zinc-900 border-white/10 text-zinc-400"
                          }`}
                        >
                          {o.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {config.floatingOrientation === "free" && (
                    <p className="text-[11px] text-zinc-400">
                      {t.freeWindowHint}
                    </p>
                  )}
                </div>
              )}

              {config.positionMode !== "floating" && (
                <>
                  <div className="mt-3 flex items-center justify-between pt-3 border-t border-white/10">
                    <span className="text-xs text-zinc-300">{t.alignment}</span>
                    <div className="flex gap-1.5">
                      {alignmentOptions.map((a) => (
                        <button
                          key={a.value}
                          type="button"
                          onClick={() => updateConfig({ alignment: a.value })}
                          className={`px-2.5 py-1 rounded-md text-xs border cursor-pointer ${
                            config.alignment === a.value
                              ? "bg-sky-500/20 border-sky-400 text-sky-200"
                              : "bg-zinc-900 border-white/10 text-zinc-400"
                          }`}
                        >
                          {a.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <SliderRow
                    label={t.edgeOffset}
                    value={config.edgeOffset}
                    min={0}
                    max={60}
                    unit="px"
                    onChange={(v) => updateConfig({ edgeOffset: v })}
                  />
                </>
              )}

              <div className="mt-3 pt-3 border-t border-white/10">
                <ToggleRow
                  label={t.alwaysOnTop}
                  checked={config.alwaysOnTop}
                  onChange={(v) => updateConfig({ alwaysOnTop: v })}
                />
              </div>
            </Section>

            <Section title={t.secIcons}>
              <SliderRow
                label={t.iconSize}
                value={config.iconSize}
                min={24}
                max={96}
                unit="px"
                onChange={(v) => updateConfig({ iconSize: v })}
              />
              <SliderRow
                label={t.iconGap}
                value={config.iconGap}
                min={0}
                max={32}
                unit="px"
                onChange={(v) => updateConfig({ iconGap: v })}
              />
              <SliderRow
                label={t.dockPadding}
                value={config.dockPadding}
                min={4}
                max={28}
                unit="px"
                onChange={(v) => updateConfig({ dockPadding: v })}
              />
            </Section>

            <Section title={t.secHover}>
              <div className="flex items-center justify-between">
                <span className="text-xs text-zinc-300">
                  {t.hoverBorderColor}
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={config.hoverBorderColor}
                    onChange={(e) =>
                      updateConfig({ hoverBorderColor: e.target.value })
                    }
                    className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                  />
                  <span className="text-xs font-mono text-zinc-400">
                    {config.hoverBorderColor}
                  </span>
                </div>
              </div>
              <SliderRow
                label={t.hoverBorderOpacity}
                value={Math.round((config.hoverBorderOpacity ?? 1) * 100)}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => updateConfig({ hoverBorderOpacity: v / 100 })}
              />
              <SliderRow
                label={t.hoverBorderWidth}
                value={config.hoverBorderWidth}
                min={1}
                max={5}
                unit="px"
                onChange={(v) => updateConfig({ hoverBorderWidth: v })}
              />
              <ToggleRow
                label={t.showAddButton}
                checked={config.showAddButton}
                onChange={(v) => updateConfig({ showAddButton: v })}
              />
            </Section>
          </>
        )}

        {tab === "appearance" && (
          <>
            <Section title={t.secBackground}>
              <div className="flex items-center justify-between">
                <span className="text-xs text-zinc-300">
                  {t.backgroundColor}
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={config.backgroundColor}
                    onChange={(e) =>
                      updateConfig({ backgroundColor: e.target.value })
                    }
                    className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                  />
                  <span className="text-xs font-mono text-zinc-400">
                    {config.backgroundColor}
                  </span>
                </div>
              </div>
              <SliderRow
                label={t.backgroundOpacity}
                value={Math.round(config.backgroundOpacity * 100)}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => updateConfig({ backgroundOpacity: v / 100 })}
              />
              <ToggleRow
                label={t.backdropBlur}
                checked={config.backdropBlur}
                onChange={(v) => updateConfig({ backdropBlur: v })}
              />
            </Section>

            <Section title={t.secBorder}>
              <div className="flex items-center justify-between">
                <span className="text-xs text-zinc-300">{t.borderColor}</span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={config.borderColor}
                    onChange={(e) =>
                      updateConfig({ borderColor: e.target.value })
                    }
                    className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                  />
                  <span className="text-xs font-mono text-zinc-400">
                    {config.borderColor}
                  </span>
                </div>
              </div>
              <SliderRow
                label={t.borderOpacity}
                value={Math.round(config.borderOpacity * 100)}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => updateConfig({ borderOpacity: v / 100 })}
              />
              <SliderRow
                label={t.borderWidth}
                value={config.borderWidth}
                min={0}
                max={8}
                unit="px"
                onChange={(v) => updateConfig({ borderWidth: v })}
              />
              <SliderRow
                label={t.borderRadius}
                value={config.borderRadius}
                min={0}
                max={48}
                unit="px"
                onChange={(v) => updateConfig({ borderRadius: v })}
              />
            </Section>
          </>
        )}

        {tab === "apps" && (
          <Section
            title={t.secRegisteredApps}
            action={
              <button
                type="button"
                onClick={handleAddApps}
                className="px-2.5 py-1 rounded-md text-xs font-medium bg-sky-500 hover:bg-sky-400 text-zinc-950 flex items-center gap-1 cursor-pointer"
              >
                <Plus size={13} /> {t.addApp}
              </button>
            }
          >
            {config.apps.length === 0 ? (
              <div className="py-8 text-center text-xs text-zinc-500">
                {t.emptyAppsHint}
              </div>
            ) : (
              <div className="space-y-2 relative">
                {config.apps.map((app, index) => {
                  const isDragging = draggingAppId === app.id;
                  return (
                    <div
                      key={app.id}
                      ref={(el) => {
                        if (el) {
                          appItemRefs.current.set(app.id, el);
                        } else {
                          appItemRefs.current.delete(app.id);
                        }
                      }}
                      onPointerDown={(e) => handleAppPointerDown(e, app.id)}
                      className={`p-2.5 rounded-xl border flex items-center gap-2.5 select-none ${
                        isDragging
                          ? "relative z-20 bg-zinc-800/95 border-sky-400 shadow-lg shadow-black/50 ring-1 ring-sky-400/40 cursor-grabbing"
                          : "bg-zinc-900/90 border-white/10 hover:border-white/20 transition-colors cursor-grab"
                      }`}
                    >
                    <TooltipIcon title={t.reorderApp} desc={t.reorderAppDesc}>
                      <div className="p-1 text-zinc-500 hover:text-zinc-300 cursor-grab active:cursor-grabbing shrink-0">
                        <GripVertical size={14} />
                      </div>
                    </TooltipIcon>
                    <div className="w-10 h-10 rounded-lg bg-zinc-800 flex items-center justify-center shrink-0 overflow-hidden">
                      {app.iconDataUrl ? (
                        <img
                          src={app.iconDataUrl}
                          alt={app.name}
                          draggable={false}
                          className="w-9 h-9 object-contain pointer-events-none"
                        />
                      ) : (
                        <AppWindow size={20} className="text-zinc-400" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <input
                        type="text"
                        value={app.name}
                        onChange={(e) => handleRenameApp(app.id, e.target.value)}
                        onMouseDown={(e) => e.stopPropagation()}
                        className="w-full bg-transparent text-xs font-medium text-zinc-100 focus:outline-none focus:bg-white/5 rounded px-1 py-0.5"
                      />
                      <p
                        className="text-[10px] text-zinc-500 truncate px-1"
                        title={app.path}
                      >
                        {app.path}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <TooltipIcon title={t.moveUp} desc={t.moveUpDesc}>
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => handleMoveApp(index, -1)}
                          className="p-1.5 rounded-md hover:bg-white/10 text-zinc-400 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp size={13} />
                        </button>
                      </TooltipIcon>
                      <TooltipIcon title={t.moveDown} desc={t.moveDownDesc}>
                        <button
                          type="button"
                          disabled={index === config.apps.length - 1}
                          onClick={() => handleMoveApp(index, 1)}
                          className="p-1.5 rounded-md hover:bg-white/10 text-zinc-400 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown size={13} />
                        </button>
                      </TooltipIcon>
                      <TooltipIcon title={t.customIcon} desc={t.customIconDesc}>
                        <button
                          type="button"
                          onClick={() => handleChangeIcon(app)}
                          className="p-1.5 rounded-md hover:bg-white/10 text-zinc-400 hover:text-zinc-200 cursor-pointer"
                        >
                          <ImageIcon size={13} />
                        </button>
                      </TooltipIcon>
                      <TooltipIcon
                        title={t.revealInFolder}
                        desc={t.revealInFolderDesc}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            invoke("reveal_in_folder", { path: app.path }).catch(
                              console.error
                            )
                          }
                          className="p-1.5 rounded-md hover:bg-white/10 text-zinc-400 hover:text-zinc-200 cursor-pointer"
                        >
                          <FolderOpen size={13} />
                        </button>
                      </TooltipIcon>
                      <TooltipIcon title={t.remove} desc={t.removeDesc} alignRight>
                        <button
                          type="button"
                          onClick={() => handleRemoveApp(app.id)}
                          className="p-1.5 rounded-md hover:bg-red-500/20 text-zinc-400 hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 size={13} />
                        </button>
                      </TooltipIcon>
                    </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Section>
        )}

        {tab === "system" && (
          <>
            <Section title={t.secAutostart}>
              <ToggleRow
                label={t.autostartLabel}
                checked={autostartChecked}
                onChange={handleToggleAutostart}
              />
              {autostartError && (
                <p className="text-[11px] text-amber-400 mt-1">{autostartError}</p>
              )}
            </Section>

            <Section title={t.secReset}>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-zinc-400">{t.resetDesc}</span>
                <button
                  type="button"
                  onClick={handleResetDefaults}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-zinc-200 flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <RotateCcw size={13} /> {t.resetBtn}
                </button>
              </div>
            </Section>

            <Section title={t.secAbout}>
              <p className="text-xs text-zinc-300 font-medium">
                {t.appName} v1.1.0
              </p>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                {t.aboutDesc}
              </p>
            </Section>
          </>
        )}
      </main>

      {/* Unsaved Changes Confirmation Modal */}
      {showUnsavedModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-2xl bg-zinc-900 border border-white/15 shadow-2xl p-5 space-y-4">
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-zinc-100">
                {t.unsavedTitle}
              </h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                {t.unsavedDesc}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowUnsavedModal(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:bg-white/10 cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={async () => {
                  setShowUnsavedModal(false);
                  await emit("config-preview", savedConfig).catch(() => {});
                  await forceCloseWindow();
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-white/10 cursor-pointer"
              >
                {t.discardAndClose}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ok = await handleSave();
                  if (ok) {
                    setShowUnsavedModal(false);
                    await forceCloseWindow();
                  }
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-zinc-950 cursor-pointer"
              >
                {t.saveAndClose}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sponsor Modal */}
      {showSponsorModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
          onClick={() => setShowSponsorModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-zinc-900 border border-white/15 shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <img src={sponIcon} alt={t.sponsor} className="w-5 h-5" />
                <h3 className="text-sm font-semibold text-zinc-100">
                  {t.sponsor}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSponsorModal(false)}
                className="p-1 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-white/10 cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <p className="text-xs text-zinc-400">{t.sponsorDesc}</p>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-zinc-950/80 border border-white/10 p-3 flex flex-col items-center gap-2">
                <span className="text-xs font-medium text-zinc-200">
                  {t.kakaobank}
                </span>
                <div className="w-36 h-36 rounded-lg bg-white p-1.5 flex items-center justify-center overflow-hidden">
                  <img
                    src={kakaobankImg}
                    alt={t.kakaobank}
                    className="w-full h-full object-contain"
                  />
                </div>
              </div>

              <div className="rounded-xl bg-zinc-950/80 border border-white/10 p-3 flex flex-col items-center gap-2">
                <span className="text-xs font-medium text-zinc-200">
                  {t.paypal}
                </span>
                <div className="w-36 h-36 rounded-lg bg-white p-1.5 flex items-center justify-center overflow-hidden">
                  <img
                    src={paypalImg}
                    alt={t.paypal}
                    className="w-full h-full object-contain"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => openUrl(PAYPAL_URL).catch(console.error)}
                  className="w-full mt-0.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-400/30 flex items-center justify-center gap-1 cursor-pointer transition-colors"
                >
                  <ExternalLink size={12} />
                  {t.paypalLinkLabel}
                </button>
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setShowSponsorModal(false)}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-white/10 cursor-pointer"
              >
                {t.closeWindow}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Privacy Policy Modal */}
      {showPrivacyModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
          onClick={() => setShowPrivacyModal(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-zinc-900 border border-white/15 shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck size={16} className="text-sky-400" />
                <h3 className="text-sm font-semibold text-zinc-100">
                  {t.privacyPolicy}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                className="p-1 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-white/10 cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
            <p className="text-xs text-zinc-300 leading-relaxed">
              {t.privacyDesc}
            </p>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-zinc-950 cursor-pointer"
              >
                {t.confirm}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TooltipIcon({
  title,
  desc,
  alignRight,
  children,
}: {
  title: string;
  desc: string;
  alignRight?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="relative group/tip inline-flex items-center">
      {children}
      <div
        className={`pointer-events-none opacity-0 group-hover/tip:opacity-100 transition-opacity duration-150 absolute bottom-full mb-1.5 z-50 w-max max-w-[200px] px-2.5 py-1.5 rounded-lg bg-zinc-950/95 border border-white/15 shadow-xl text-left ${
          alignRight ? "right-0" : "left-1/2 -translate-x-1/2"
        }`}
      >
        <div className="text-[11px] font-semibold text-zinc-100 leading-tight">
          {title}
        </div>
        <div className="text-[10px] text-zinc-400 leading-snug mt-0.5">
          {desc}
        </div>
      </div>
    </div>
  );
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl bg-zinc-900/60 border border-white/10 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold text-zinc-200 tracking-tight">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-zinc-300">{label}</span>
        <span className="font-mono text-zinc-400">
          {value}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="thin-slider w-full cursor-pointer"
      />
    </div>
  );
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between cursor-pointer py-0.5">
      <span className="text-xs text-zinc-300">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`w-9 h-5 rounded-full transition-colors relative cursor-pointer ${
          checked ? "bg-sky-500" : "bg-zinc-700"
        }`}
      >
        <span
          className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform absolute top-[3px] ${
            checked ? "translate-x-[19px]" : "translate-x-[3px]"
          }`}
        />
      </button>
    </label>
  );
}
