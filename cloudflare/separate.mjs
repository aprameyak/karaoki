import * as ort from "onnxruntime-web/wasm";
import { DemucsProcessor } from "demucs-web";
import { wav } from "./wav.mjs";

const url =
  "https://huggingface.co/timcsy/demucs-web-onnx/resolve/92e33df61cfc9eb820272aaa62d2ef6dcf4d950d/htdemucs_embedded.onnx";
const digest =
  "e5e425c17683f163a472462eb5f5a4ffcd11c31858d57fbd0833b012d8b88077";
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = self.location.origin + "/";

self.onmessage = async ({ data: [left, right] }) => {
  try {
    postMessage({ status: "Loading the separation model…" });
    const response = await fetch(url, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    if (!response.ok) throw new Error();
    const bytes = await response.arrayBuffer();
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    if (
      Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("") !==
      digest
    )
      throw new Error();
    postMessage({ status: "Separating vocals on this device…" });
    const processor = new DemucsProcessor({
      ort,
      sessionOptions: { executionProviders: ["wasm"] },
      onProgress: ({ progress }) =>
        postMessage({
          status: "Separating · " + Math.round(progress * 100) + "%",
        }),
    });
    await processor.loadModel(bytes);
    const { vocals } = await processor.separate(left, right);
    for (let i = 0; i < left.length; i++) {
      left[i] -= vocals.left[i];
      right[i] -= vocals.right[i];
    }
    postMessage({
      backing: wav(left, right),
      vocals: wav(vocals.left, vocals.right),
    });
  } catch {
    postMessage({
      error:
        "Separation failed. Check your connection and try a shorter track on a desktop.",
    });
  }
};
