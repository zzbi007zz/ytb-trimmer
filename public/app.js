import { api } from "./api.js";

const IS_MOCK = window.location.search.includes("mock=1");
const MIN_SELECTION_SEC = 0.1;

const $ = (id) => document.getElementById(id);

const els = {
  form: $("state-form"),
  urlForm: $("url-form"),
  urlInput: $("url-input"),
  fetchBtn: $("fetch-btn"),
  progress: $("state-progress"),
  progressMeta: $("progress-meta"),
  videoTitle: $("video-title"),
  videoDuration: $("video-duration"),
  progressBar: $("progress-bar"),
  barFill: $("bar-fill"),
  stageLabel: $("stage-label"),
  editor: $("state-editor"),
  editorTitle: $("editor-title"),
  editorDuration: $("editor-duration"),
  waveform: $("waveform"),
  wavePlaceholder: $("wave-placeholder"),
  startInput: $("start-input"),
  endInput: $("end-input"),
  playBtn: $("play-btn"),
  stopBtn: $("stop-btn"),
  exportWavBtn: $("export-wav-btn"),
  exportMp3Btn: $("export-mp3-btn"),
  newVideoBtn: $("new-video-btn"),
  status: $("status"),
};

const state = {
  videoId: null,
  title: "",
  duration: 0,
  start: 0,
  end: 0,
  unsubscribe: null,
  wavesurfer: null,
  regionsPlugin: null,
  region: null,
  audio: null,
  exporting: false,
};

function fmtClock(totalSeconds) {
  const cs = Math.max(0, Math.round(totalSeconds * 100));
  const minutes = Math.floor(cs / 6000);
  const seconds = Math.floor((cs % 6000) / 100);
  const centis = cs % 100;
  return `${minutes}:${String(seconds).padStart(2, "0")}.${String(centis).padStart(2, "0")}`;
}

function parseClock(text) {
  const match = text.trim().match(/^(\d+):([0-5]?\d)\.(\d{1,2})$/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]) + Number(match[3].padEnd(2, "0")) / 100;
}

function fmtShort(totalSeconds) {
  const total = Math.floor(Math.max(0, totalSeconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function show(section) {
  for (const el of [els.form, els.progress, els.editor]) el.hidden = el !== section;
}

function setStatus(message, isError = false) {
  els.status.textContent = message;
  els.status.classList.toggle("error", isError);
}

function setTimeInput(input, value) {
  if (document.activeElement !== input) input.value = value;
}

function refreshTimeInputs() {
  els.startInput.value = fmtClock(state.start);
  els.endInput.value = fmtClock(state.end);
}

function teardownPlayback() {
  if (state.unsubscribe) {
    state.unsubscribe();
    state.unsubscribe = null;
  }
  if (state.audio) {
    state.audio.pause();
    state.audio = null;
  }
  if (state.wavesurfer) {
    state.wavesurfer.destroy();
    state.wavesurfer = null;
  }
  state.regionsPlugin = null;
  state.region = null;
}

els.urlForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (state.unsubscribe) {
    state.unsubscribe();
    state.unsubscribe = null;
  }
  setStatus("");
  els.fetchBtn.disabled = true;
  try {
    const { jobId } = await api.fetchVideo(els.urlInput.value.trim());
    resetProgressView();
    show(els.progress);
    state.unsubscribe = api.subscribeEvents(jobId, handleJobEvent);
  } catch (err) {
    setStatus(err?.message || String(err), true);
  } finally {
    els.fetchBtn.disabled = false;
  }
});

function resetProgressView() {
  els.progressMeta.hidden = true;
  els.videoTitle.textContent = "";
  els.videoDuration.textContent = "";
  els.barFill.style.width = "0%";
  els.progressBar.classList.add("indeterminate");
  els.stageLabel.textContent = "Starting…";
}

function handleJobEvent(evt) {
  switch (evt.stage) {
    case "metadata":
      state.title = evt.title;
      state.duration = evt.durationSec;
      els.videoTitle.textContent = evt.title;
      els.videoDuration.textContent = fmtShort(evt.durationSec);
      els.progressMeta.hidden = false;
      els.stageLabel.textContent = "Downloading…";
      break;
    case "transcode":
      els.stageLabel.textContent = "Transcoding…";
      break;
    case "download":
      els.progressBar.classList.remove("indeterminate");
      els.barFill.style.width = `${Math.min(100, evt.pct)}%`;
      els.stageLabel.textContent = `Downloading ${Number(evt.pct).toFixed(1)}%`;
      break;
    case "ready":
      if (state.unsubscribe) {
        state.unsubscribe();
        state.unsubscribe = null;
      }
      state.videoId = evt.videoId;
      enterEditor();
      break;
    case "error":
      if (state.unsubscribe) {
        state.unsubscribe();
        state.unsubscribe = null;
      }
      show(els.form);
      setStatus(evt.error || "Unknown error", true);
      break;
  }
}

function enterEditor() {
  teardownPlayback();
  els.editorTitle.textContent = state.title;
  els.editorDuration.textContent = fmtShort(state.duration);
  els.waveform.hidden = false;
  els.wavePlaceholder.hidden = true;
  setStatus("");
  state.start = 0;
  state.end = state.duration;
  refreshTimeInputs();
  show(els.editor);
  if (IS_MOCK) initMockEditor();
  else initRealEditor();
}

function ensurePlainAudio() {
  if (!state.audio) {
    const audio = new Audio(api.audioUrl(state.videoId));
    audio.addEventListener("timeupdate", () => {
      if (!audio.paused && audio.currentTime >= state.end) audio.pause();
    });
    audio.addEventListener("error", () => setStatus("Audio preview failed to load", true));
    state.audio = audio;
  }
  return state.audio;
}

function initMockEditor() {
  els.waveform.hidden = true;
  els.wavePlaceholder.hidden = false;
  ensurePlainAudio();
}

async function loadRegionsPlugin() {
  try {
    const module = await import("/vendor/plugins/regions.esm.js");
    const RegionsPlugin = module.default;
    if (typeof RegionsPlugin?.create !== "function") return null;
    return RegionsPlugin.create();
  } catch {
    return null;
  }
}

async function initRealEditor() {
  try {
    const module = await import("/vendor/wavesurfer.esm.js");
    const WaveSurfer = module.default;
    if (!WaveSurfer) throw new Error("Vendored wavesurfer.esm.js has no default export");
    const regionsPlugin = await loadRegionsPlugin();
    if (!regionsPlugin) setStatus("Region editing unavailable — set times manually below", true);
    const ws = WaveSurfer.create({
      container: "#waveform",
      height: 128,
      waveColor: "#3d4759",
      progressColor: "#5b8cff",
      cursorColor: "#93a0b4",
      url: api.audioUrl(state.videoId),
      plugins: regionsPlugin ? [regionsPlugin] : [],
    });
    state.wavesurfer = ws;
    state.regionsPlugin = regionsPlugin;
    if (regionsPlugin) regionsPlugin.on("region-created", adoptRegion);
    ws.on("ready", () => {
      const decoded = ws.getDuration();
      if (Number.isFinite(decoded) && decoded > 0) state.duration = decoded;
      state.start = 0;
      state.end = state.duration;
      els.editorDuration.textContent = fmtShort(state.duration);
      refreshTimeInputs();
      if (regionsPlugin) {
        regionsPlugin.addRegion({
          start: state.start,
          end: state.end,
          drag: true,
          resize: true,
          color: "rgba(91, 140, 255, 0.18)",
        });
      }
    });
    ws.on("error", (err) => setStatus(String(err?.message || err), true));
  } catch (err) {
    setStatus(`Failed to load waveform: ${err?.message || err}`, true);
    ensurePlainAudio();
  }
}

function adoptRegion(region) {
  if (state.region && state.region !== region) state.region.remove();
  state.region = region;
  region.on("update", () => mirrorRegionToState(region));
  region.on("update-end", () => {
    clampRegionMinLength(region);
    mirrorRegionToState(region);
  });
  mirrorRegionToState(region);
}

function clampRegionMinLength(region) {
  if (region.end - region.start >= MIN_SELECTION_SEC) return;
  const max = state.duration || region.end;
  let start = region.start;
  let end = start + MIN_SELECTION_SEC;
  if (end > max) {
    end = max;
    start = Math.max(0, max - MIN_SELECTION_SEC);
  }
  region.setOptions({ start, end });
}

function mirrorRegionToState(region) {
  state.start = region.start;
  state.end = region.end;
  setTimeInput(els.startInput, fmtClock(region.start));
  setTimeInput(els.endInput, fmtClock(region.end));
}

for (const input of [els.startInput, els.endInput]) {
  input.addEventListener("input", onTimeInput);
}

function onTimeInput() {
  const start = parseClock(els.startInput.value);
  const end = parseClock(els.endInput.value);
  if (start === null || end === null) return;
  if (start < 0 || end > state.duration || end - start < MIN_SELECTION_SEC) return;
  state.start = start;
  state.end = end;
  if (state.region) state.region.setOptions({ start, end });
}

function selectionIsValid() {
  if (state.end - state.start >= MIN_SELECTION_SEC) return true;
  setStatus("Selection must be at least 0.1s long", true);
  return false;
}

els.playBtn.addEventListener("click", () => {
  if (!selectionIsValid()) return;
  if (state.wavesurfer) {
    state.wavesurfer.play(state.start, state.end);
    return;
  }
  const audio = ensurePlainAudio();
  audio.currentTime = state.start;
  audio.play().catch((err) => setStatus(`Playback failed: ${err.message}`, true));
});

els.stopBtn.addEventListener("click", () => {
  state.audio?.pause();
  state.wavesurfer?.pause();
});

async function runExport(format) {
  if (state.exporting) return;
  if (!selectionIsValid()) return;
  state.exporting = true;
  const buttons = [els.exportWavBtn, els.exportMp3Btn];
  const active = format === "mp3" ? els.exportMp3Btn : els.exportWavBtn;
  const labels = buttons.map((button) => button.textContent);
  buttons.forEach((button) => {
    button.disabled = true;
  });
  active.classList.add("busy");
  active.textContent = "Exporting…";
  setStatus("");
  try {
    const clip = await api.exportClip(state.videoId, state.start, state.end, format);
    triggerDownload(api.downloadUrl(clip.exportId), clip.filename);
    setStatus(`Saved ${clip.filename}`);
  } catch (err) {
    setStatus(err?.message || String(err), true);
  } finally {
    state.exporting = false;
    active.classList.remove("busy");
    buttons.forEach((button, i) => {
      button.textContent = labels[i];
      button.disabled = false;
    });
  }
}

els.exportWavBtn.addEventListener("click", () => runExport("wav"));
els.exportMp3Btn.addEventListener("click", () => runExport("mp3"));

function triggerDownload(url, filename) {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

els.newVideoBtn.addEventListener("click", resetSession);

function resetSession() {
  teardownPlayback();
  state.videoId = null;
  state.title = "";
  state.duration = 0;
  state.start = 0;
  state.end = 0;
  els.urlInput.value = "";
  els.progressMeta.hidden = true;
  els.barFill.style.width = "0%";
  els.progressBar.classList.add("indeterminate");
  els.waveform.hidden = false;
  els.wavePlaceholder.hidden = true;
  setStatus("");
  show(els.form);
  els.urlInput.focus();
}

show(els.form);
