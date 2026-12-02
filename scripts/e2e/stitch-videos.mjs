#!/usr/bin/env node
/**
 * Joins WebM clips into one, in the system's Chrome: each clip plays onto a canvas that MediaRecorder records (real
 * time). Used by record-demo.mjs, because the ffmpeg Playwright installs has no concat demuxer or filter.
 *
 *   node scripts/e2e/stitch-videos.mjs <out.webm> <clip1.webm> <clip2.webm> …
 */
import { createWriteStream } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

export async function stitch(outFile, clips, size = { width: 1280, height: 720 }) {
  const dir = dirname(resolve(clips[0]));
  const out = createWriteStream(outFile);
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--autoplay-policy=no-user-gesture-required", "--allow-file-access-from-files"] });
  try {
    const page = await browser.newPage({ viewport: size });
    await page.exposeFunction("tfChunk", (b64) => out.write(Buffer.from(b64, "base64")));
    await page.goto(pathToFileURL(resolve(dir, basename(clips[0]))).href.replace(/[^/]*$/, ""));
    await page.setContent(`<canvas id="c" width="${size.width}" height="${size.height}"></canvas><video id="v" muted playsinline></video>`);
    await page.evaluate(
      async ({ urls, size }) => {
        const canvas = document.getElementById("c");
        const g = canvas.getContext("2d");
        const video = document.getElementById("v");
        const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: "video/webm;codecs=vp9", videoBitsPerSecond: 4_000_000 });
        const pending = [];
        rec.ondataavailable = (e) => {
          if (!e.data.size) return;
          pending.push(
            e.data.arrayBuffer().then((buf) => {
              let s = "";
              const bytes = new Uint8Array(buf);
              for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
              return window.tfChunk(btoa(s));
            }),
          );
        };
        rec.start(1000);
        for (const url of urls) {
          video.src = url;
          await video.play();
          await new Promise((done) => {
            const draw = () => {
              g.drawImage(video, 0, 0, size.width, size.height);
              if (video.ended) done();
              else requestAnimationFrame(draw);
            };
            draw();
          });
        }
        await new Promise((done) => {
          rec.onstop = done;
          rec.stop();
        });
        await Promise.all(pending);
      },
      { urls: clips.map((c) => pathToFileURL(resolve(c)).href), size },
    );
  } finally {
    await browser.close();
    await new Promise((done) => out.end(done));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [outFile, ...clips] = process.argv.slice(2);
  if (!outFile || clips.length === 0) {
    console.error("usage: node scripts/e2e/stitch-videos.mjs <out.webm> <clip1.webm> …");
    process.exit(2);
  }
  await stitch(outFile, clips);
  console.log(`wrote ${outFile}`);
}
