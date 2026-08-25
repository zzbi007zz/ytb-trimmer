import type { ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

const TMP_ROOT = fileURLToPath(new URL("../tmp/", import.meta.url));

interface Session {
  dir: string;
  title?: string;
}

const sessions = new Map<string, Session>();

let killers: Array<() => void> = [];

export function beginSession(videoId: string): string {
  wipePreviousSessions();
  const dir = path.join(TMP_ROOT, videoId);
  fs.mkdirSync(dir, { recursive: true });
  sessions.set(videoId, { dir });
  return dir;
}

function wipePreviousSessions(): void {
  abortRunning();
  if (!fs.existsSync(TMP_ROOT)) return;
  for (const entry of fs.readdirSync(TMP_ROOT)) {
    fs.rmSync(path.join(TMP_ROOT, entry), { recursive: true, force: true });
  }
}

export function sessionDir(videoId: string): string | undefined {
  return sessions.get(videoId)?.dir;
}

export function setTitle(videoId: string, title: string): void {
  const session = sessions.get(videoId);
  if (session) session.title = title;
}

export function getTitle(videoId: string): string | undefined {
  return sessions.get(videoId)?.title;
}

export function findSourceFile(videoId: string): string | undefined {
  const dir = sessionDir(videoId);
  if (!dir || !fs.existsSync(dir)) return undefined;
  const candidates = fs
    .readdirSync(dir)
    .filter((name) => /^source\./.test(name))
    .sort();
  const preferred = candidates.find((name) => name === "source.m4a");
  const chosen = preferred ?? candidates[0];
  return chosen ? path.join(dir, chosen) : undefined;
}

export function track(child: ChildProcess): void {
  const kill = () => {
    try {
      child.kill("SIGKILL");
    } catch {}
  };
  killers.push(kill);
  child.once("close", () => {
    killers = killers.filter((entry) => entry !== kill);
  });
}

export function abortRunning(): void {
  for (const kill of killers.splice(0)) kill();
}

export function cleanupAll(): void {
  abortRunning();
  try {
    fs.rmSync(TMP_ROOT, { recursive: true, force: true });
  } catch {}
}
