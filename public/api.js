function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function postJson(path, body) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const TERMINAL_STAGES = ["ready", "error"];

const realApi = {
  async fetchVideo(url) {
    return postJson("/api/fetch", { url });
  },

  subscribeEvents(jobId, handler) {
    const source = new EventSource(`/api/events/${encodeURIComponent(jobId)}`);
    let closed = false;
    const close = () => {
      if (!closed) {
        closed = true;
        source.close();
      }
    };
    source.onmessage = (event) => {
      let payload;
      try {
        payload = JSON.parse(event.data);
      } catch {
        return;
      }
      handler(payload);
      if (TERMINAL_STAGES.includes(payload.stage)) close();
    };
    source.onerror = () => {
      if (!closed) {
        close();
        handler({ stage: "error", error: "Connection to server lost" });
      }
    };
    return close;
  },

  audioUrl(videoId) {
    return `/api/audio/${encodeURIComponent(videoId)}`;
  },

  async exportClip(videoId, startSec, endSec, format) {
    return postJson("/api/export", { videoId, startSec, endSec, format });
  },

  downloadUrl(exportId) {
    return `/api/download/${encodeURIComponent(exportId)}`;
  },
};

const MOCK_TITLE = "Mock Video — Trim Demo";
const MOCK_DURATION_SEC = 180;
const MOCK_VIDEO_ID = "mock123";

function isYouTubeUrl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === "youtu.be" || host.endsWith("youtube.com");
  } catch {
    return false;
  }
}

function buildToneWav() {
  const sampleRate = 44100;
  const seconds = 3;
  const numSamples = sampleRate * seconds;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);
  const writeAscii = (offset, text) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + numSamples * 2, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, numSamples * 2, true);
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const envelope = Math.min(1, t * 20, (seconds - t) * 20);
    view.setInt16(44 + i * 2, Math.round(Math.sin(2 * Math.PI * 440 * t) * envelope * 32000), true);
  }
  return buffer;
}

let toneUrlCache = null;

function toneUrl() {
  if (!toneUrlCache) {
    toneUrlCache = URL.createObjectURL(new Blob([buildToneWav()], { type: "audio/wav" }));
  }
  return toneUrlCache;
}

function sanitizeTitle(title) {
  return title
    .replace(/[\u0000-\u001f\u007f\\/<>:"|?*]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 120);
}

function mmss(totalSeconds) {
  const total = Math.max(0, Math.floor(totalSeconds));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}-${String(total % 60).padStart(2, "0")}`;
}

const mockApi = {
  async fetchVideo(url) {
    await sleep(300);
    if (!isYouTubeUrl(url)) throw new Error("Not a YouTube URL");
    return { jobId: `mock-job-${Date.now().toString(36)}` };
  },

  subscribeEvents(jobId, handler) {
    let cancelled = false;
    const emitLater = (ms, event) =>
      setTimeout(() => {
        if (!cancelled) handler(event);
      }, ms);
    emitLater(1000, { stage: "metadata", title: MOCK_TITLE, durationSec: MOCK_DURATION_SEC });
    const steps = 24;
    for (let i = 1; i <= steps; i++) {
      emitLater(1200 + Math.round((2800 * i) / steps), {
        stage: "download",
        pct: Math.round((1000 * i) / steps) / 10,
      });
    }
    emitLater(4200, { stage: "ready", videoId: MOCK_VIDEO_ID });
    return () => {
      cancelled = true;
    };
  },

  audioUrl() {
    return toneUrl();
  },

  async exportClip(_videoId, startSec, endSec, format) {
    await sleep(800);
    const ext = format === "mp3" ? "mp3" : "wav";
    return {
      exportId: `mock-export-${Date.now().toString(36)}`,
      filename: `${sanitizeTitle(MOCK_TITLE)}_${mmss(startSec)}_${mmss(endSec)}.${ext}`,
    };
  },

  downloadUrl() {
    return toneUrl();
  },
};

export const api = window.location.search.includes("mock=1") ? mockApi : realApi;
