import { build } from "esbuild";
import { compile, compileString } from "sass";
import { createHash } from "node:crypto";
import { basename, join, resolve } from "node:path";
import { copyFileSync, cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

const source = "scripts/groovebin";
const site = resolve(process.argv[2] || "_site");
const target = join(site, "apps/groovebin");
mkdirSync(join(target, "scan"), { recursive: true });
cpSync(join(source, "public"), target, { recursive: true });
await build({
  entryPoints: { groovebin: join(source, "main.tsx") },
  outdir: target,
  bundle: true,
  format: "esm",
  splitting: true,
  jsx: "automatic",
  target: ["es2022", "safari16"],
  chunkNames: "chunks/[name]-[hash]",
  minify: true,
  legalComments: "external",
  define: { "process.env.NODE_ENV": '"production"' },
});

const theme = compileString('@use "themes"; @use "retro";', { loadPaths: ["_sass"], style: "compressed" });
const app = compile(join(source, "globals.css"), { style: "compressed" });
writeFileSync(join(target, "groovebin.css"), theme.css + "\n" + app.css);

for (const name of [
  "tesseract.js/dist/worker.min.js",
  "tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
  "tesseract.js-core/tesseract-core-lstm.wasm.js",
  "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
])
  copyFileSync(join("node_modules", name), join(target, "scan", basename(name)));
for (const name of ["tesseract.js", "tesseract.js-core", "@zxing/library"]) {
  const license = readdirSync("node_modules/" + name).find((f) => /^licen[cs]e(\.|$)/i.test(f));
  if (license) copyFileSync(join("node_modules", name, license), join(target, basename(name) + "-license.txt"));
}

// Keep the shell available offline. Fetch larger OCR files on first use.
const shared = ["/assets/js/theme.js", "/assets/fonts/Sora-Regular.woff2", "/assets/fonts/Sora-Semibold.woff2", "/assets/fonts/VT323-Regular.woff2"];
const files = readdirSync(target, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && !f.name.endsWith(".txt") && f.name !== "sw.js")
  .map((f) => join(f.parentPath, f.name).slice(target.length + 1))
  .sort();
const worker = readFileSync(join(source, "worker.js"), "utf8");
const hash = createHash("sha256").update(worker);
for (const f of [...files, ...shared]) hash.update(f).update(readFileSync(join(f.startsWith("/") ? site : target, f)));
writeFileSync(
  join(target, "sw.js"),
  "const version = 'groovebin-" +
    hash.digest("hex").slice(0, 20) +
    "';\n" +
    "const assets = " +
    JSON.stringify([...shared, ...files]) +
    ";\n" +
    worker
);
console.log("Built Groovebin at " + target);
