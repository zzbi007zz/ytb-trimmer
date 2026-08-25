# YouTube → Audio Trimmer

Localhost web app: paste a YouTube URL, the audio downloads with live progress, drag a start/end range on the waveform, export the trimmed clip as WAV or MP3 straight to your Downloads folder. One video at a time. Everything runs on your machine — no server, no accounts.

## Prerequisites

- Node.js 20+
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) and FFmpeg

```sh
brew install yt-dlp ffmpeg
```

## Run

```sh
npm install
npm run dev
```

Open the printed URL (defaults to `http://localhost:3456`; the port auto-increments if busy, or set `PORT`).

## Usage

1. Paste a YouTube URL (`youtube.com`, `youtu.be`, `music.youtube.com`) and click **Fetch**.
2. Watch download progress; the audio loads onto a waveform when ready.
3. Drag the highlighted region (or type `mm:ss.cs` values) to select the clip. Minimum length 0.1s.
4. Click **Play selection** to preview exactly what will be exported.
5. Pick **WAV** or **MP3**, click **Export clip** — the file downloads automatically as `{title}_{start}_{end}.{ext}`.

Re-trim freely after download — the source audio stays cached until you fetch another video or quit the app (`tmp/` is wiped on exit).

## Environment variables

| Variable | Values | Purpose |
|---|---|---|
| `YT_COOKIES_BROWSER` | `chrome` \| `safari` \| `firefox` | Required for age-restricted/member videos and some bot-checks |
| `PORT` | any port | Override default `3456` |

## Mock mode

Develop the UI without network access:

```
http://localhost:3456/?mock=1
```

The frontend uses an identical API adapter that serves a generated tone instead of real audio.

## Troubleshooting

| Message | Fix |
|---|---|
| `Not a YouTube URL` | Use a direct video link, not a playlist/channel |
| `Video unavailable` / private | Nothing to fix — video is gone or restricted |
| Audio download blocked (HTTP 403) | `brew upgrade yt-dlp` first; if it persists, set `YT_COOKIES_BROWSER=chrome\|safari\|firefox`, restart, and log into YouTube in that browser |
| Age-restricted message | Set `YT_COOKIES_BROWSER=chrome\|safari\|firefox`, restart app, log into YouTube in that browser once |
| Sign-in/bot check | Same as above |
| `yt-dlp not found` | `brew install yt-dlp` |
| `ffmpeg not found` | `brew install ffmpeg` |

Downloads occasionally break when YouTube changes something — update the binary with `brew upgrade yt-dlp`.

## Project layout

```
youtube-audio-trimmer/
├── src/
│   ├── server.ts      # express bootstrap, static + vendor routes, port fallback
│   ├── api.ts         # REST endpoints per api-contract.md
│   ├── pipeline.ts    # job registry, SSE event fan-out, fetch→download flow
│   ├── sessions.ts    # tmp/<videoId> lifecycle, process tracking, cleanup
│   ├── ytdlp.ts       # metadata + download with progress parsing
│   ├── ffmpeg.ts      # transcode + one-pass trim/export
│   ├── filenames.ts   # sanitized export filename builder
│   └── binaries.ts    # startup check with brew hints
└── public/
    ├── index.html     # three-state UI shell
    ├── style.css
    ├── api.js         # real/mock API adapter (contract in ../plans)
    └── app.js         # wavesurfer.js v7 editor, region ↔ input sync
```

Personal use only. Respect YouTube's Terms of Service and copyright law.
