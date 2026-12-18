import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ArrowRight, Download, ExternalLink, Sparkles } from "lucide-react";
import { useStrings } from "../i18n";
import { UpdateInfo } from "../types";
import { MarkdownContent } from "./MarkdownContent";

const FALLBACK_RELEASES_URL =
  "https://github.com/creatorjosephkr/dock-do/releases/latest";

export function UpdateView() {
  const t = useStrings();
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    invoke<UpdateInfo | null>("get_pending_update")
      .then((info) => {
        if (info) {
          setUpdateInfo(info);
        }
      })
      .catch(() => {});
  }, []);

  const handleLater = useCallback(async () => {
    try {
      await getCurrentWindow().close();
    } catch {
      // ignore
    }
  }, []);

  const handleDownloadAndExit = useCallback(async () => {
    if (opening) return;
    setOpening(true);
    const targetUrl = updateInfo?.htmlUrl || FALLBACK_RELEASES_URL;
    try {
      await openUrl(targetUrl);
    } catch {
      // ignore opener errors before exiting
    }
    try {
      await invoke("exit_app");
    } catch {
      await getCurrentWindow().close();
    }
  }, [opening, updateInfo]);

  return (
    <div className="flex h-screen w-screen flex-col bg-zinc-900 text-zinc-100 select-none">
      {/* Header */}
      <div className="border-b border-zinc-800 bg-zinc-900/95 px-5 py-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400 ring-1 ring-sky-500/30">
            <Sparkles className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-base font-bold text-zinc-50">
              {t.updateTitle}
            </h1>
            <p className="mt-0.5 text-xs text-zinc-400">{t.updateSubtitle}</p>
            {updateInfo && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-md bg-zinc-800 px-2 py-0.5 font-mono text-zinc-300">
                  {t.updateCurrentVersion} v{updateInfo.currentVersion}
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-zinc-500" />
                <span className="rounded-md bg-sky-500/20 px-2 py-0.5 font-mono font-semibold text-sky-300 ring-1 ring-sky-500/30">
                  {t.updateLatestVersion} v{updateInfo.latestVersion}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Release notes (Markdown) */}
      <div className="flex-1 overflow-y-auto px-5 py-4 select-text">
        {updateInfo?.body ? (
          <MarkdownContent content={updateInfo.body} />
        ) : (
          <p className="text-xs text-zinc-400">{t.updateNoNotes}</p>
        )}
      </div>

      {/* Footer */}
      <div className="border-t border-zinc-800 bg-zinc-900/95 px-5 py-3.5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] text-zinc-400">
            {t.updateDownloadHint}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleLater}
              disabled={opening}
              className="rounded-lg border border-zinc-700 bg-zinc-800 px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-50 cursor-pointer"
            >
              {t.updateLater}
            </button>
            <button
              type="button"
              onClick={handleDownloadAndExit}
              disabled={opening}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-400 disabled:opacity-60 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t.updateDownload}</span>
              <ExternalLink className="h-3 w-3 opacity-80" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
