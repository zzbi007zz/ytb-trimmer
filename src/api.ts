import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Router, json } from "express";
import type { Request, Response } from "express";
import { exportClip } from "./ffmpeg.js";
import { exportFilename } from "./filenames.js";
import { createJob, errorMessage, getJob, subscribe } from "./pipeline.js";
import {
  VIDEO_ID_RE,
  findSourceFile,
  getTitle,
  sessionDir,
} from "./sessions.js";

const MIME_BY_EXT: Record<string, string> = {
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".webm": "audio/webm",
  ".opus": "audio/ogg",
};

interface DownloadRecord {
  filePath: string;
  filename: string;
}

const downloads = new Map<string, DownloadRecord>();

export const apiRouter = Router();

apiRouter.use(json());

apiRouter.post("/fetch", (req: Request, res: Response) => {
  const url = typeof req.body?.url === "string" ? req.body.url.trim() : "";
  const videoId = extractVideoId(url);
  if (!videoId) {
    res.status(400).json({ error: "Not a YouTube URL" });
    return;
  }
  res.json({ jobId: createJob(url, videoId) });
});

apiRouter.get("/events/:jobId", (req: Request, res: Response) => {
  const job = getJob(String(req.params.jobId));
  if (!job) {
    res.status(404).json({ error: "Unknown jobId" });
    return;
  }
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  const unsubscribe = subscribe(job, res);
  const heartbeat = setInterval(() => {
    if (!res.writableEnded) res.write(": hb\n\n");
  }, 25_000);
  res.on("error", () => undefined);
  res.on("close", () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
});

apiRouter.get("/audio/:videoId", (req: Request, res: Response) => {
  const videoId = String(req.params.videoId);
  if (!VIDEO_ID_RE.test(videoId)) {
    res.status(400).json({ error: "Bad video id" });
    return;
  }
  const file = findSourceFile(videoId);
  if (!file) {
    res.status(404).json({ error: "No downloaded audio for this video" });
    return;
  }
  res.setHeader("Content-Type", MIME_BY_EXT[path.extname(file)] ?? "application/octet-stream");
  res.sendFile(file);
});

apiRouter.post("/export", async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const videoId = typeof body.videoId === "string" ? body.videoId : "";
  const startSec = Number(body.startSec);
  const endSec = Number(body.endSec);
  const format = body.format === "mp3" ? "mp3" : body.format === "wav" ? "wav" : null;

  if (!VIDEO_ID_RE.test(videoId)) {
    res.status(400).json({ error: "Bad videoId" });
    return;
  }
  if (!format) {
    res.status(400).json({ error: "Format must be wav or mp3" });
    return;
  }
  if (
    !Number.isFinite(startSec) ||
    !Number.isFinite(endSec) ||
    startSec < 0 ||
    startSec >= endSec ||
    endSec - startSec < 0.1
  ) {
    res.status(400).json({ error: "Invalid range: need start < end with length ≥ 0.1s" });
    return;
  }
  const src = findSourceFile(videoId);
  if (!src) {
    res.status(404).json({ error: "No downloaded audio for this video" });
    return;
  }
  const dir = sessionDir(videoId);
  if (!dir) {
    res.status(404).json({ error: "No downloaded audio for this video" });
    return;
  }

  const exportId = randomUUID();
  const dest = path.join(dir, `clip-${exportId}.${format}`);
  const filename = exportFilename(getTitle(videoId) ?? "clip", startSec, endSec, format);

  try {
    await exportClip({ src, startSec, endSec, format, dest });
  } catch (err) {
    res.status(500).json({ error: errorMessage(err) });
    return;
  }

  downloads.set(exportId, { filePath: dest, filename });
  res.json({ exportId, filename });
});

apiRouter.get("/download/:exportId", (req: Request, res: Response) => {
  const record = downloads.get(String(req.params.exportId));
  if (!record || !fs.existsSync(record.filePath)) {
    res.status(404).json({ error: "Unknown export" });
    return;
  }
  sendAttachment(res, record.filePath, record.filename);
});

export function extractVideoId(raw: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(parsed.protocol)) return null;
  const host = parsed.hostname.replace(/^www\./, "");
  if (host === "youtu.be") {
    const id = parsed.pathname.split("/").filter(Boolean)[0] ?? "";
    return VIDEO_ID_RE.test(id) ? id : null;
  }
  if (!["youtube.com", "music.youtube.com", "m.youtube.com"].includes(host)) return null;
  const pathMatch = parsed.pathname.match(/^\/(?:shorts|live|embed|v)\/([A-Za-z0-9_-]{11})/);
  if (pathMatch?.[1]) return pathMatch[1];
  const id = parsed.searchParams.get("v") ?? "";
  return VIDEO_ID_RE.test(id) ? id : null;
}

function sendAttachment(res: Response, filePath: string, filename: string): void {
  const asciiFallback = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
  res.sendFile(filePath);
}
