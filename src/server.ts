import { fileURLToPath } from "node:url";
import express from "express";
import { apiRouter } from "./api.js";
import { requireBinaries } from "./binaries.js";
import { cleanupAll } from "./sessions.js";

requireBinaries();

const PUBLIC_DIR = fileURLToPath(new URL("../public", import.meta.url));
const WAVESURFER_DIST = fileURLToPath(
  new URL("../node_modules/wavesurfer.js/dist", import.meta.url)
);

const app = express();
app.disable("x-powered-by");
app.use("/api", apiRouter);
app.use("/vendor", express.static(WAVESURFER_DIST));
app.use(express.static(PUBLIC_DIR));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    cleanupAll();
    process.exit(0);
  });
}

function listen(port: number, attempt: number): void {
  const server = app.listen(port, () => {
    console.log(`YouTube Audio Trimmer → http://localhost:${port}`);
  });
  server.once("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE" && attempt < 10) {
      console.warn(`Port ${port} busy — trying ${port + 1}`);
      listen(port + 1, attempt + 1);
      return;
    }
    console.error(err.message);
    process.exit(1);
  });
}

listen(Number(process.env.PORT) || 3456, 0);
