import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { track } from "./sessions.js";

export class YtdlpError extends Error {}

const MISSING_BINARY = "yt-dlp not found. Install: brew install yt-dlp";
const AGE_RESTRICTED =
  "Age-restricted video. Set YT_COOKIES_BROWSER=chrome|safari|firefox and restart.";
const BOT_CHECK =
  "YouTube is asking for sign-in verification. Set YT_COOKIES_BROWSER=chrome|safari|firefox and restart.";
const BLOCKED_403 =
  "YouTube refused the audio download (HTTP 403). Try: brew upgrade yt-dlp, or set YT_COOKIES_BROWSER=chrome|safari|firefox and restart.";

function cookiesArgs(): string[] {
  const browser = process.env.YT_COOKIES_BROWSER;
  if (!browser) return [];
  if (!["chrome", "safari", "firefox"].includes(browser)) {
    console.warn(
      `Ignoring unsupported YT_COOKIES_BROWSER="${browser}" (expected chrome|safari|firefox)`
    );
    return [];
  }
  return ["--cookies-from-browser", browser];
}

function friendlyStderr(stderr: string): string {
  if (/confirm your age|age.restrict|inappropriate/i.test(stderr)) return AGE_RESTRICTED;
  if (/sign in to confirm/i.test(stderr)) return BOT_CHECK;
  if (/HTTP Error 403/i.test(stderr)) return BLOCKED_403;
  const errorLine = stderr
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("ERROR:"))
    .pop();
  if (errorLine) return errorLine.replace(/^ERROR:\s*/, "");
  const lastLine = stderr.trim().split("\n").pop()?.trim();
  return lastLine || "yt-dlp failed";
}

function runYtdlp(
  args: string[],
  opts: { cwd?: string; onData?: (chunk: string) => void }
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("yt-dlp", [...cookiesArgs(), ...args], { cwd: opts.cwd });
    track(child);
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      const text = String(chunk);
      stdout += text;
      opts.onData?.(text);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += String(chunk);
    });
    child.on("error", (err: NodeJS.ErrnoException) => {
      reject(new YtdlpError(err.code === "ENOENT" ? MISSING_BINARY : err.message));
    });
    child.on("close", (code) => {
      if (code === 0) {
        resolve(stdout);
        return;
      }
      reject(new YtdlpError(code === null ? "Cancelled" : friendlyStderr(stderr)));
    });
  });
}

export interface VideoMeta {
  id: string;
  title: string;
  durationSec: number;
}

export async function fetchMetadata(url: string): Promise<VideoMeta> {
  const out = await runYtdlp(["--dump-json", "--no-playlist", "--no-warnings", url], {});
  const jsonLine = out.split("\n").find((line) => line.trim().startsWith("{"));
  if (!jsonLine) throw new YtdlpError("Could not read video metadata");
  const info = JSON.parse(jsonLine) as {
    _type?: string;
    id?: string;
    title?: unknown;
    duration?: unknown;
  };
  if (info._type === "playlist") {
    throw new YtdlpError("Playlist URLs are not supported — paste a single video");
  }
  if (
    typeof info.id !== "string" ||
    typeof info.title !== "string" ||
    typeof info.duration !== "number"
  ) {
    throw new YtdlpError("Unsupported video — live streams have no fixed duration");
  }
  return { id: info.id, title: info.title, durationSec: info.duration };
}

const PCT_RE = /\[download\]\s+([\d.]+)%/g;

function isHttp403(err: unknown): boolean {
  return err instanceof YtdlpError && /HTTP Error 403/.test(err.message);
}

function removePartials(dir: string): void {
  for (const name of fs.readdirSync(dir)) {
    if (/^source\./.test(name)) fs.rmSync(path.join(dir, name), { force: true });
  }
}

export async function downloadAudio(
  url: string,
  dir: string,
  onProgress: (pct: number) => void
): Promise<{ file: string; ext: string }> {
  const args = [
    "-f",
    "bestaudio[ext=m4a]/bestaudio",
    "--newline",
    "--no-playlist",
    "--no-warnings",
    "-o",
    "source.%(ext)s",
    url,
  ];
  let lastPct = -1;
  const onData = (chunk: string): void => {
    for (const match of chunk.matchAll(PCT_RE)) {
      const pct = Number.parseFloat(match[1] ?? "");
      if (Number.isFinite(pct) && pct > lastPct) {
        lastPct = pct;
        onProgress(pct);
      }
    }
  };
  try {
    await runYtdlp(args, { cwd: dir, onData });
  } catch (err) {
    if (!isHttp403(err)) throw err;
    removePartials(dir);
    try {
      await runYtdlp(args, { cwd: dir, onData });
    } catch (retryErr) {
      throw isHttp403(retryErr) ? new YtdlpError(BLOCKED_403) : retryErr;
    }
  }
  const file = fs.readdirSync(dir).find((name) => /^source\./.test(name));
  if (!file) throw new YtdlpError("Download finished but no audio file was produced");
  return { file: path.join(dir, file), ext: path.extname(file).slice(1) };
}
