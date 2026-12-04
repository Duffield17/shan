// Headless export: vite build -> static server -> Chromium steps frames -> PNGs -> ffmpeg MP4.
// Usage: tsx scripts/export.ts --scene scenes/compare [--compare] [--motion after] [--debug]
//                              [--out out/name.mp4] [--keep-frames]
import { execFileSync, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import renderCfg from "../config/render.json";

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
const opt = (n: string, d?: string) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const root = resolve(import.meta.dirname, "..");
const scene = opt("scene", "scenes/apartment-demo")!;
const out = resolve(root, opt("out", `out/${scene.split("/").pop()}${flag("compare") ? "-compare" : ""}.mp4`)!);
const framesDir = out.replace(/\.mp4$/, "_frames");

if (!flag("no-build")) execFileSync("npx", ["vite", "build", "--logLevel", "warn"], { cwd: root, stdio: "inherit" });
const dist = join(root, "dist");
const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".css": "text/css" };
const server = createServer((req, res) => {
  const p = join(dist, decodeURIComponent((req.url ?? "/").split("?")[0]).replace(/^\/$/, "/index.html"));
  if (!p.startsWith(dist) || !existsSync(p)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": types[extname(p)] ?? "application/octet-stream" }).end(readFileSync(p));
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const port = (server.address() as { port: number }).port;

const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: renderCfg.width, height: renderCfg.height } });
page.on("console", (m: { type(): string; text(): string }) => { if (m.type() === "error") console.error("[page]", m.text()); });
page.on("pageerror", (e: Error) => { console.error("[page]", e.message); process.exitCode = 1; });
await page.addInitScript(() => { (window as unknown as { __headless: boolean }).__headless = true; });
await page.goto(`http://127.0.0.1:${port}/index.html?preview=0`);
await page.waitForFunction(() => !!(window as unknown as { __engine?: unknown }).__engine);
const info = await page.evaluate(async (o: Record<string, unknown>) => {
  const w = window as unknown as { __engine: { init(o: unknown): Promise<{ frames: number }> }; __COMPARE?: unknown };
  return w.__engine.init(o);
}, { scene, motion: opt("motion", "after"), debug: flag("debug"), compare: flag("compare") ? "__COMPARE__" : undefined });
const frames = Number(opt("frames", String(info.frames)));
rmSync(framesDir, { recursive: true, force: true }); mkdirSync(framesDir, { recursive: true });
const t0 = Date.now();
for (let f = 0; f < frames; f++) {
  const url: string = await page.evaluate((fr: number) => {
    const e = (window as unknown as { __engine: { frame(f: number): void; capture(): string } }).__engine;
    e.frame(fr); return e.capture();
  }, f);
  writeFileSync(join(framesDir, `f${String(f).padStart(5, "0")}.png`), Buffer.from(url.split(",")[1], "base64"));
  if (f % 30 === 0) process.stdout.write(`\r  frame ${f}/${frames}`);
}
const logs = await page.evaluate(() => (window as unknown as { __engine: { logs(): unknown } }).__engine.logs());
writeFileSync(out.replace(/\.mp4$/, ".events.json"), JSON.stringify(logs, null, 1));
await browser.close(); server.close();
console.log(`\r  ${frames} frames in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
mkdirSync(resolve(out, ".."), { recursive: true });
const ff = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(renderCfg.fps), "-i", join(framesDir, "f%05d.png"),
  "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "slow", "-movflags", "+faststart", out], { stdio: "inherit" });
if (ff.status !== 0) throw new Error("ffmpeg failed");
if (!flag("keep-frames")) rmSync(framesDir, { recursive: true, force: true });
console.log(`wrote ${out}`);
