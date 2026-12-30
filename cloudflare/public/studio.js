import { setupLibrary } from "./library.js";
import { resetRecording, connectRecorder } from "./recorder.js";
import { resetSheet, showSheet, stopMelody } from "./sheet.js";
import { setBacking } from "./lyrics.js";
const get = (id) => document.getElementById(id);
const song = get("song");
const start = get("start");
const cancel = get("cancel");
const status = get("status");
const tracks = get("tracks");
const speed = get("speed");
let worker, vocals;
const original = get("original");
function busy(active) {
  song.disabled = get("library").disabled = active;
  start.disabled = get("transcribe").disabled = active || !song.files.length;
  get("voiceScore").disabled = active;
  cancel.hidden = true;
}

function finish(message) {
  worker?.terminate();
  worker = null;
  status.textContent = message;
  busy(false);
}

function clear() {
  resetRecording();
  for (const player of get("results").querySelectorAll("audio")) {
    player.pause();
    URL.revokeObjectURL(player.src);
  }
  tracks.replaceChildren();
  get("transport").replaceChildren();
  get("results").hidden = true;
}

function track(label, blob) {
  const row = document.createElement("div");
  row.className = "track";
  const player = document.createElement("audio");
  player.controls = true;
  player.src = URL.createObjectURL(blob);
  player.playbackRate = Number(speed.value);
  player.setAttribute("aria-label", label);
  player.onplay = () => {
    original.pause();
    stopMelody();
    for (const other of get("results").querySelectorAll("audio"))
      if (other !== player) other.pause();
  };
  const link = document.createElement("a");
  link.href = player.src;
  link.download = label + ".wav";
  link.textContent = "Download WAV";
  link.setAttribute("aria-label", "Download " + label + " WAV");
  row.append(label, link);
  if (label === "Backing track") {
    setBacking(player);
    get("transport").prepend(row);
    connectRecorder(player, blob);
  } else tracks.append(row, player);
}

speed.onchange = () => {
  for (const player of get("results").querySelectorAll("audio"))
    player.playbackRate = Number(speed.value);
};
song.onchange = () => {
  clear();
  resetSheet();
  vocals = null;
  get("words").value = get("lrc").value = "";
  if (original.src) URL.revokeObjectURL(original.src);
  original.removeAttribute("src");
  original.hidden = true;
  const file = song.files[0];
  if (!file || file.size > 60_000_000) {
    song.value = "";
    return finish("Choose a file under 60 MB.");
  }
  original.src = URL.createObjectURL(file);
  original.hidden = false;
  finish("Ready. Choose separation or sheet music.");
};
cancel.onclick = () => finish("Cancelled.");
start.onclick = async () => {
  const file = song.files[0];
  if (!file || file.size > 60_000_000)
    return finish("Choose a file under 60 MB.");
  busy(true);
  status.textContent = "Reading audio…";
  try {
    const context = new OfflineAudioContext(2, 1, 44100);
    const audio = await context.decodeAudioData(await file.arrayBuffer());
    if (audio.duration > 300 || audio.numberOfChannels > 2)
      return finish("Choose mono or stereo audio up to five minutes long.");
    const left = audio.getChannelData(0).slice();
    const right = audio.getChannelData(audio.numberOfChannels - 1).slice();
    worker = new Worker("/separate.js", { type: "module" });
    cancel.hidden = false;
    worker.onerror = () =>
      finish("Could not start separation. Try an updated desktop browser.");
    worker.onmessage = ({ data }) => {
      if (data.status) {
        status.textContent = data.status;
        return;
      }
      if (data.error) return finish(data.error);
      clear();
      get("title").textContent = file.name;
      track("Backing track", data.backing);
      vocals = data.vocals;
      track("Vocals", vocals);
      get("results").hidden = false;
      finish("Tracks ready. Download them before leaving this page.");
    };
    worker.postMessage([left, right], [left.buffer, right.buffer]);
  } catch {
    finish("Could not read this file. Try a WAV or MP3.");
  }
};
original.onplay = () => {
  stopMelody();
  for (const p of get("results").querySelectorAll("audio")) p.pause();
};
get("transcribe").onclick = () => transcribe(song.files[0]);
get("voiceScore").onclick = () => transcribe(vocals);

async function transcribe(file) {
  busy(true);
  status.textContent = "Reading audio…";
  try {
    const ctx = new OfflineAudioContext(1, 1, 22050);
    const audio = await ctx.decodeAudioData(await file.arrayBuffer());
    if (audio.duration > 300 || audio.numberOfChannels > 2)
      return finish("Choose mono or stereo audio up to five minutes long.");
    const samples = audio.getChannelData(0).slice();
    if (audio.numberOfChannels === 2) {
      const right = audio.getChannelData(1);
      for (let i = 0; i < samples.length; i++)
        samples[i] = (samples[i] + right[i]) / 2;
    }
    worker = new Worker("/transcribe.js", { type: "module" });
    cancel.hidden = false;
    status.textContent = "Listening for notes…";
    worker.onerror = () =>
      finish("Could not load transcription. Reload and try again.");
    worker.onmessage = async ({ data }) => {
      if (data.error) return finish(data.error);
      if (data.progress !== undefined) {
        status.textContent =
          "Finding notes · " + Math.round(data.progress * 100) + "%";
        return;
      }
      if (!data.notes.length)
        return finish(
          "No clear notes found. Try an isolated voice or instrument.",
        );
      worker.terminate();
      cancel.hidden = true;
      status.textContent = "Writing sheet music…";
      try {
        await showSheet(
          data.notes,
          file === vocals ? "Vocal melody" : file.name,
        );
        finish("Sheet music ready. Check the notes before exporting.");
        get("sheet").scrollIntoView();
      } catch {
        resetSheet();
        finish("Could not display these notes. Try a shorter track.");
      }
    };
    worker.postMessage(samples, [samples.buffer]);
  } catch {
    finish("Could not read this file. Try a WAV or MP3.");
  }
}

setupLibrary(song, busy);
