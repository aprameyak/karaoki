import { build } from "esbuild";
import { cp, copyFile, mkdir } from "node:fs/promises";

await mkdir("dist", { recursive: true });
await cp("public", "dist", { recursive: true });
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
