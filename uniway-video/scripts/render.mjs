import { bundle } from "@remotion/bundler";
import { openBrowser, selectComposition, renderMedia, renderStill } from "@remotion/renderer";
import path from "node:path";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));
fs.mkdirSync("review", { recursive: true });
fs.mkdirSync("out", { recursive: true });
const browserExecutable =
  process.env.CHROME_PATH ||
  [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].find(fs.existsSync);
const options = {
  browserExecutable,
  chromeMode: browserExecutable ? "chrome-for-testing" : "headless-shell",
  chromiumOptions: { headless: true },
};
const serveUrl = await bundle({
  entryPoint: path.resolve("src/index.tsx"),
  publicDir: path.resolve("public"),
  outDir: path.resolve("review/site"),
});
const browser = await openBrowser("chrome", options);
const common = { ...options, serveUrl, puppeteerInstance: browser, timeoutInMilliseconds: 90000 };
const frames = [
  65, 214, 314, 464, 558, 705, 869, 1011, 1101, 1175, 1287, 1381, 1481, 1639, 1827, 1952, 2042, 2157, 2310,
  2495, 2686, 2832, 2974, 3098,
];
try {
  const composition = await selectComposition({ ...common, id: "UniWay" });
  console.log(
    "UniWay",
    composition.width,
    composition.height,
    composition.fps,
    composition.durationInFrames,
  );
  if (process.argv.includes("--preview")) {
    const list = process.argv.slice(3).length ? process.argv.slice(3).map(Number) : frames;
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        while (list.length) {
          const frame = list.shift();
          await renderStill({
            ...common,
            composition,
            frame,
            scale: 0.5,
            imageFormat: "png",
            output: "review/key-" + frame + ".png",
          });
          console.log("Key", frame);
        }
      }),
    );
  } else {
    const outputLocation = path.resolve("review/visual.mp4");
    let last = -1;
    const start = Date.now();
    await renderMedia({
      ...common,
      composition,
      codec: "h264",
      pixelFormat: "yuv420p",
      colorSpace: "bt709",
      x264Preset: "medium",
      concurrency: Number(process.env.WORKERS || 5),
      crf: 16,
      muted: true,
      outputLocation,
      imageFormat: "png",
      overwrite: true,
      onProgress: ({ renderedFrames, encodedFrames, progress }) => {
        const n = Math.floor(progress * 40);
        if (n !== last) {
          console.log(
            Math.round((Date.now() - start) / 1000) + "s",
            renderedFrames,
            encodedFrames,
            Math.floor(progress * 100) + "%",
          );
          last = n;
        }
      },
    });
    const bin = path.resolve(
      "node_modules/@remotion",
      fs.readdirSync("node_modules/@remotion").find((s) => s.startsWith("compositor-")),
      process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg",
    );
    execFileSync(
      bin,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        outputLocation,
        "-i",
        "public/audio/mix.wav",
        "-map",
        "0:v",
        "-map",
        "1:a",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-ar",
        "48000",
        "-b:a",
        "256k",
        "-movflags",
        "+faststart",
        "-metadata",
        "title=UniWay | Giao hàng tiện chuyến",
        "-metadata:s:a:0",
        "language=vie",
        "out/uniway-supply-chain-explainer.mp4",
      ],
      { stdio: "inherit" },
    );
    console.log("Đã xuất video");
  }
} finally {
  await browser.close({ silent: true });
}
