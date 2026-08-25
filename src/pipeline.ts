import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { exportClip, transcodeToM4a } from "./ffmpeg.js";
import * as sessions from "./sessions.js";
import { downloadAudio, fetchMetadata } from "./ytdlp.js";

export type TrimEvent =
  | { stage: "metadata"; title: string; durationSec: number }
  | { stage: "download"; pct: number }
  | { stage: "transcode" }
  | { stage: "ready"; videoId: string }
  | { stage: "error"; error: string };

interface SseClient {
  write(chunk: string): unknown;
  end(): unknown;
}

type TerminalState = "ready" | "error";

interface Job {
  id: string;
  url: string;
  videoId: string;
  dir: string;
  log: TrimEvent[];
  clients: Set<SseClient>;
  finished: false | TerminalState;
  cancelled: boolean;
}

const jobs = new Map<string, Job>();

export function createJob(url: string, videoId: string): string {
  for (const job of jobs.values()) job.cancelled = true;
  const dir = sessions.beginSession(videoId);
  const id = randomUUID();
  const job: Job = {
    id,
    url,
    videoId,
    dir,
    log: [],
    clients: new Set(),
    finished: false,
    cancelled: false,
  };
  jobs.set(id, job);
  void runPipeline(job);
  return id;
}

export function getJob(id: string): Job | undefined {
  return jobs.get(id);
}

export function subscribe(job: Job, client: SseClient): () => void {
  for (const evt of job.log) sendTo(client, evt);
  if (job.finished) return () => undefined;
  job.clients.add(client);
  return () => job.clients.delete(client);
}

function sendTo(client: SseClient, evt: TrimEvent): void {
  client.write(`data: ${JSON.stringify(evt)}\n\n`);
}

function emit(job: Job, evt: TrimEvent): void {
  job.log.push(evt);
  const payload = `data: ${JSON.stringify(evt)}\n\n`;
  for (const client of job.clients) client.write(payload);
  if (evt.stage === "ready" || evt.stage === "error") {
    job.finished = evt.stage as TerminalState;
    for (const client of job.clients) client.end();
    job.clients.clear();
  }
}

async function runPipeline(job: Job): Promise<void> {
  try {
    const meta = await fetchMetadata(job.url);
    if (job.cancelled) return;
    sessions.setTitle(job.videoId, meta.title);
    emit(job, { stage: "metadata", title: meta.title, durationSec: meta.durationSec });

    const download = await downloadAudio(job.url, job.dir, (pct) =>
      emit(job, { stage: "download", pct })
    );
    if (job.cancelled) return;

    let audioFile = download.file;
    if (download.ext !== "m4a") {
      emit(job, { stage: "transcode" });
      const normalized = path.join(job.dir, "source.m4a");
      await transcodeToM4a(audioFile, normalized);
      fs.rmSync(audioFile, { force: true });
      audioFile = normalized;
    }
    if (job.cancelled) return;
    emit(job, { stage: "ready", videoId: job.videoId });
  } catch (err) {
    if (job.cancelled) return;
    emit(job, { stage: "error", error: errorMessage(err) });
  }
}

export function errorMessage(err: unknown): string {
  return err instanceof Error && err.message ? err.message : "Unexpected error";
}
