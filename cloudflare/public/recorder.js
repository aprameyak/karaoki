import { wav } from "./wav.mjs";

const el = (id) => document.getElementById(id);
const button = el("record");
const message = el("recordStatus");
const mix = el("mix");
let player,
  recorder,
  take,
  source,
  generation = 0;

function release() {
  if (mix.src) URL.revokeObjectURL(mix.src);
  mix.removeAttribute("src");
  el("downloadMix").removeAttribute("href");
  el("take").hidden = true;
}

export function resetRecording() {
  generation++;
  stop();
  release();
  take = source = null;
  message.textContent = "";
}

function stop() {
  if (recorder?.state === "recording") recorder.stop();
  recorder?.stream.getTracks().forEach((track) => track.stop());
  recorder = null;
  button.textContent = "Record a take";
}

export function connectRecorder(audio, blob) {
  player = audio;
  source = blob;
  player.addEventListener("pause", stop);
  player.addEventListener("seeking", stop);
  player.addEventListener("ratechange", stop);
  button.disabled =
    !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder;
  if (button.disabled)
    message.textContent = "Recording requires microphone support and HTTPS.";
}

async function render() {
  const id = ++generation;
  el("remix").disabled = true;
  try {
    const decoder = new OfflineAudioContext(2, 1, 44100);
    const [backing, voice] = await Promise.all(
      [source, take].map(async (blob) =>
        decoder.decodeAudioData(await blob.arrayBuffer()),
      ),
    );
    const context = new OfflineAudioContext(2, backing.length, 44100);
    function add(buffer, volume, delay) {
      const node = context.createBufferSource();
      node.buffer = buffer;
      const gain = context.createGain();
      gain.gain.value = volume;
      node.connect(gain).connect(context.destination);
      node.start(Math.max(0, delay), Math.max(0, -delay));
    }
    add(backing, Number(el("backingLevel").value), 0);
    add(
      voice,
      Number(el("voiceLevel").value),
      Number(el("offset").value) / 1000,
    );
    const audio = await context.startRendering();
    if (id !== generation) return;
    release();
    mix.src = URL.createObjectURL(
      wav(audio.getChannelData(0), audio.getChannelData(1)),
    );
    el("downloadMix").href = mix.src;
    el("take").hidden = false;
    message.textContent = "Listen back and adjust the mix before downloading.";
  } catch {
    if (id === generation)
      message.textContent = "Could not mix that recording. Try a longer take.";
  } finally {
    el("remix").disabled = false;
  }
}

el("remix").onclick = render;
button.onclick = async () => {
  if (recorder) {
    player.pause();
    stop();
    return;
  }
  const id = ++generation;
  button.disabled = true;
  message.textContent = "Waiting for microphone permission…";
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (id !== generation) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    mix.pause();
    player.pause();
    el("speed").value = "1";
    el("speed").dispatchEvent(new Event("change"));
    player.currentTime = 0;
    if (player.seeking)
      await new Promise((resolve) =>
        player.addEventListener("seeked", resolve, { once: true }),
      );
    if (id !== generation) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    const chunks = [];
    const capture = (recorder = new MediaRecorder(stream));
    capture.ondataavailable = (e) => chunks.push(e.data);
    capture.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      if (id !== generation) return;
      take = new Blob(chunks, { type: capture.mimeType });
      message.textContent = "Mixing on this device…";
      render();
    };
    capture.start();
    await player.play();
    button.textContent = "Stop recording";
    message.textContent = "Recording. Pause the backing track to finish.";
  } catch {
    stream?.getTracks().forEach((track) => track.stop());
    if (id === generation) {
      stop();
      message.textContent =
        "Recording could not start. Check microphone access and try again.";
    }
  } finally {
    button.disabled = false;
  }
};
window.addEventListener("pagehide", resetRecording);
