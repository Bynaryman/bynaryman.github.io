import { build } from "esbuild";
import { compile, compileString } from "sass";
import { createHash } from "node:crypto";
import { basename, join, relative, resolve, sep } from "node:path";
import { copyFileSync, cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";

const source = "src";
const target = resolve("dist");
// Do not ship stale split chunks in the offline cache after a rebuild.
rmSync(target, { recursive: true, force: true });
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

const theme = compileString('@use "themes"; @use "retro";', { loadPaths: [join(source, "styles")], style: "compressed" });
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
const files = readdirSync(target, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && !f.name.endsWith(".txt") && f.name !== "sw.js")
  .map((f) => relative(target, join(f.parentPath, f.name)).split(sep).join("/"))
  .sort();
const worker = readFileSync(join(source, "worker.js"), "utf8");
const hash = createHash("sha256").update(worker);
for (const f of files) hash.update(f).update(readFileSync(join(target, f)));
writeFileSync(
  join(target, "sw.js"),
  "const version = 'groovebin-" +
    hash.digest("hex").slice(0, 20) +
    "';\n" +
    "const assets = " +
    JSON.stringify(files) +
    ";\n" +
    worker
);
console.log("Built Groovebin at " + target);
