const get = (id) => document.getElementById(id);
const song = get("song");
const start = get("start");
const cancel = get("cancel");
const status = get("status");
const tracks = get("tracks");
const speed = get("speed");
let worker;

function finish(message) {
  worker?.terminate();
  worker = null;
  status.textContent = message;
  start.disabled = !song.files.length;
  song.disabled = false;
  cancel.hidden = true;
}

function clear() {
  for (const player of tracks.querySelectorAll("audio")) {
    player.pause();
    URL.revokeObjectURL(player.src);
  }
  tracks.replaceChildren();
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
    for (const other of tracks.querySelectorAll("audio"))
      if (other !== player) other.pause();
  };
  const link = document.createElement("a");
  link.href = player.src;
  link.download = label + ".wav";
  link.textContent = "Download WAV";
  link.setAttribute("aria-label", "Download " + label + " WAV");
  row.append(label, link);
  tracks.append(row, player);
}

speed.onchange = () => {
  for (const player of tracks.querySelectorAll("audio"))
    player.playbackRate = Number(speed.value);
};
song.onchange = () => {
  clear();
  finish("Ready to separate on this device.");
};
cancel.onclick = () => finish("Cancelled.");
start.onclick = async () => {
  const file = song.files[0];
  if (!file || file.size > 60_000_000)
    return finish("Choose a file under 60 MB.");
  song.disabled = start.disabled = true;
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
      track("Vocals", data.vocals);
      get("results").hidden = false;
      finish("Tracks ready. Download them before leaving this page.");
    };
    worker.postMessage([left, right], [left.buffer, right.buffer]);
  } catch {
    finish("Could not read this file. Try a WAV or MP3.");
  }
};
