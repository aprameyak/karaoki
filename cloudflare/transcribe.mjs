import { setBackend } from "@tensorflow/tfjs";
import {
  BasicPitch,
  noteFramesToTime,
  outputToNotesPoly,
} from "@spotify/basic-pitch";

self.onmessage = async ({ data }) => {
  try {
    await setBackend("cpu");
    const frames = [],
      onsets = [];
    const model = new BasicPitch(
      new URL("/model/model.json", location.href).href,
    );
    await model.evaluateModel(
      data,
      (f, o) => {
        frames.push(...f);
        onsets.push(...o);
      },
      (progress) => postMessage({ progress }),
    );
    const notes = noteFramesToTime(
      outputToNotesPoly(frames, onsets, 0.35, 0.35, 5),
    );
    postMessage({ notes });
  } catch {
    postMessage({
      error:
        "Could not read the notes. Try a shorter recording in a desktop browser.",
    });
  }
};
