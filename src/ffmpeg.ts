import { spawn } from "node:child_process";
import { track } from "./sessions.js";

export class FfmpegError extends Error {}

const MISSING_BINARY = "ffmpeg not found. Install: brew install ffmpeg";

function runFfmpeg(args: string[], action: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]);
    track(child);
    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += String(chunk);
    });
    child.on("error", (err: NodeJS.ErrnoException) => {
      reject(new FfmpegError(err.code === "ENOENT" ? MISSING_BINARY : err.message));
    });
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      const detail = stderr.trim().split("\n").pop() ?? "";
      reject(new FfmpegError(`${action} failed${detail ? `: ${detail}` : ""}`));
    });
  });
}

export function transcodeToM4a(src: string, dest: string): Promise<void> {
  return runFfmpeg(["-i", src, "-vn", "-c:a", "aac", "-b:a", "192k", dest], "Transcode");
}

export interface ClipOptions {
  src: string;
  startSec: number;
  endSec: number;
  format: "wav" | "mp3";
  dest: string;
}

export function exportClip({
  src,
  startSec,
  endSec,
  format,
  dest,
}: ClipOptions): Promise<void> {
  const codec =
    format === "wav" ? ["-c:a", "pcm_s16le"] : ["-c:a", "libmp3lame", "-q:a", "2"];
  return runFfmpeg(
    ["-ss", String(startSec), "-i", src, "-t", String(endSec - startSec), "-vn", ...codec, dest],
    "Export"
  );
}
