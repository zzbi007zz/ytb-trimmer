import { spawnSync } from "node:child_process";

interface RequiredBinary {
  bin: string;
  args: string[];
  hint: string;
}

const REQUIRED_BINARIES: RequiredBinary[] = [
  { bin: "yt-dlp", args: ["--version"], hint: "brew install yt-dlp" },
  { bin: "ffmpeg", args: ["-version"], hint: "brew install ffmpeg" },
];

function binaryExists(bin: string, args: string[]): boolean {
  try {
    const result = spawnSync(bin, args, { stdio: "ignore" });
    return !result.error && result.status === 0;
  } catch {
    return false;
  }
}

export function requireBinaries(): void {
  for (const { bin, args, hint } of REQUIRED_BINARIES) {
    if (!binaryExists(bin, args)) {
      console.error(`${bin} not found. Install: ${hint}`);
      process.exit(1);
    }
  }
}
