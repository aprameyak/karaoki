const el = (id) => document.getElementById(id);
let tools, notes, playback, renderer;
const edits = new Map();
const selection = el("note");
const settings = ["tempo", "instrument", "grid", "shift", "arrangement"].map(
  el,
);

export function stopMelody() {
  playback?.close();
  playback = null;
  el("listen").textContent = "Play melody";
}

export function resetSheet() {
  stopMelody();
  edits.clear();
  notes = null;
  el("paper").replaceChildren();
  el("sheet").hidden = true;
  for (const link of [el("xml"), el("midi")]) {
    if (link.href) URL.revokeObjectURL(link.href);
    link.removeAttribute("href");
  }
}

function download(id, data, type) {
  const link = el(id);
  if (link.href) URL.revokeObjectURL(link.href);
  link.href = URL.createObjectURL(new Blob([data], { type }));
}

function line() {
  const result = tools.melody(
    notes,
    +el("tempo").value,
    +el("shift").value,
    +el("grid").value,
    +el("arrangement").value,
  );
  for (const note of result) {
    note.pitch = Math.max(
      0,
      Math.min(127, note.pitch + (edits.get(note.start) || 0)),
    );
    note.chord = note.chord.filter((pitch) => pitch !== note.pitch);
  }
  return result;
}

async function draw() {
  stopMelody();
  const melody = line();
  const instrument = el("instrument").value;
  const bpm = +el("tempo").value;
  const selected = Math.max(0, selection.selectedIndex);
  selection.replaceChildren(
    ...melody.map(
      (n, i) => new Option(i + 1 + " · " + tools.nameOf(n.pitch), n.start),
    ),
  );
  selection.selectedIndex = Math.min(selected, melody.length - 1);
  const xml = tools.musicXML(melody, bpm, instrument);
  await renderer.load(xml);
  renderer.render();
  download("xml", xml, "application/vnd.recordare.musicxml+xml");
  download("midi", tools.midiFile(melody, bpm, instrument), "audio/midi");
}

export async function showSheet(events, title) {
  resetSheet();
  tools ??= await import("/score.js");
  notes = events;
  if (!el("instrument").options.length) {
    for (const name of Object.keys(tools.instruments))
      el("instrument").add(new Option(name, name));
  }
  el("sheet").hidden = false;
  el("scoreTitle").textContent = title;
  renderer ??= new tools.OpenSheetMusicDisplay(el("paper"), {
    autoResize: false,
    drawTitle: false,
    backend: "svg",
    pageFormat: "A4_P",
  });
  await draw();
}
async function update() {
  try {
    await draw();
  } catch {
    resetSheet();
    el("status").textContent = "Could not redraw this score. Transcribe again.";
  }
}
for (const input of settings)
  input.onchange = () => {
    if (input.type === "number" && (!input.value || !input.checkValidity()))
      input.value = input.defaultValue;
    if (input.id === "tempo" || input.id === "grid") edits.clear();
    update();
  };
for (const [id, delta] of [
  ["lower", -1],
  ["raise", 1],
])
  el(id).onclick = () => {
    const n = line()[selection.selectedIndex];
    if (n.pitch + delta < 12 || n.pitch + delta > 115) return;
    edits.set(n.start, (edits.get(n.start) || 0) + delta);
    update();
  };
el("print").onclick = () => window.print();
el("listen").onclick = async () => {
  if (playback) return stopMelody();
  document.querySelectorAll("audio").forEach((a) => a.pause());
  const ctx = (playback = new AudioContext());
  await ctx.resume();
  if (playback !== ctx) return;
  const start = ctx.currentTime + 0.1;
  const unit = 15 / +el("tempo").value;
  el("listen").textContent = "Stop melody";
  const melody = line();
  for (const [i, n] of melody.entries()) {
    const group = [n.pitch, ...n.chord];
    for (const pitch of group) {
      const osc = ctx.createOscillator(),
        volume = ctx.createGain();
      const at = start + n.start * unit,
        end = at + n.length * unit;
      osc.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
      volume.gain.setValueAtTime(0, at);
      volume.gain.linearRampToValueAtTime(0.15 / group.length, at + 0.01);
      volume.gain.linearRampToValueAtTime(0, end);
      osc.connect(volume).connect(ctx.destination);
      if (pitch === n.pitch)
        osc.onended = () => {
          if (playback === ctx) {
            if (i === melody.length - 1) stopMelody();
            else selection.selectedIndex = i + 1;
          }
        };
      osc.start(at);
      osc.stop(end);
    }
  }
};
