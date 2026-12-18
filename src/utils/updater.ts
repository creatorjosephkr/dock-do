import { getVersion } from "@tauri-apps/api/app";
import { UpdateInfo } from "../types";

const GITHUB_RELEASES_API =
  "https://api.github.com/repos/creatorjosephkr/dock-do/releases/latest";
const FALLBACK_RELEASES_URL =
  "https://github.com/creatorjosephkr/dock-do/releases/latest";

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  draft?: boolean;
  prerelease?: boolean;
}

interface ParsedSemver {
  parts: [number, number, number];
  prerelease: string;
}

function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, "");
}

function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = normalizeVersion(raw).split("+")[0];
  const dashIdx = cleaned.indexOf("-");
  const core = dashIdx >= 0 ? cleaned.slice(0, dashIdx) : cleaned;
  const prerelease = dashIdx >= 0 ? cleaned.slice(dashIdx + 1) : "";

  const segments = core.split(".");
  if (segments.length === 0 || segments.length > 3) {
    return null;
  }

  const nums = [0, 0, 0];
  for (let i = 0; i < segments.length; i += 1) {
    if (!/^\d+$/.test(segments[i])) {
      return null;
    }
    nums[i] = Number.parseInt(segments[i], 10);
  }

  return {
    parts: [nums[0], nums[1], nums[2]],
    prerelease,
  };
}

export function isNewerVersion(latestRaw: string, currentRaw: string): boolean {
  const latest = parseSemver(latestRaw);
  const current = parseSemver(currentRaw);
  if (!latest || !current) {
    return false;
  }

  for (let i = 0; i < 3; i += 1) {
    if (latest.parts[i] !== current.parts[i]) {
      return latest.parts[i] > current.parts[i];
    }
  }

  // Same major.minor.patch: stable release > prerelease
  if (current.prerelease && !latest.prerelease) {
    return true;
  }
  if (!current.prerelease && latest.prerelease) {
    return false;
  }
  if (current.prerelease && latest.prerelease) {
    return latest.prerelease > current.prerelease;
  }

  return false;
}

export async function checkForUpdates(): Promise<UpdateInfo | null> {
  try {
    const currentVersion = await getVersion();
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 8000);

    let response: Response;
    try {
      response = await fetch(GITHUB_RELEASES_API, {
        headers: {
          Accept: "application/vnd.github+json",
        },
        cache: "no-store",
        signal: controller.signal,
      });
    } finally {
      window.clearTimeout(timeoutId);
    }

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as GitHubReleaseResponse;
    if (data.draft || data.prerelease || !data.tag_name) {
      return null;
    }

    const latestVersion = normalizeVersion(data.tag_name);
    if (!isNewerVersion(latestVersion, currentVersion)) {
      return null;
    }

    return {
      currentVersion: normalizeVersion(currentVersion),
      latestVersion,
      releaseName: (data.name || data.tag_name).trim(),
      body: (data.body || "").trim(),
      htmlUrl: data.html_url || FALLBACK_RELEASES_URL,
    };
  } catch {
    return null;
  }
}
