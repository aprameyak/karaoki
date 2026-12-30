import { build } from "esbuild";
import { cp, copyFile, mkdir } from "node:fs/promises";

await mkdir("dist", { recursive: true });
await cp("public", "dist", { recursive: true });
await copyFile(
  "../apps/web/public/demo/before-full-mix.mp3",
  "dist/practice.mp3",
);
for (const ext of ["wasm", "mjs"]) {
  const name = "ort-wasm-simd-threaded." + ext;
  await copyFile("node_modules/onnxruntime-web/dist/" + name, "dist/" + name);
}
await build({
  entryPoints: ["separate.mjs"],
  outfile: "dist/separate.js",
  bundle: true,
  format: "esm",
  minify: true,
});
await cp("node_modules/@spotify/basic-pitch/model", "dist/model", {
  recursive: true,
});
await copyFile(
  "node_modules/@spotify/basic-pitch/LICENSE",
  "dist/model/LICENSE.txt",
);
await build({
  entryPoints: ["transcribe.mjs", "score.mjs"],
  outdir: "dist",
  bundle: true,
  format: "esm",
  minify: true,
});
await copyFile("wav.mjs", "dist/wav.mjs");
