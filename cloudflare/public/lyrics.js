const el = (id) => document.getElementById(id);
const words = el("words");
let player,
  lines = [];
function refresh() {
  const active = lines.findLast((line) => line.time <= player.currentTime);
  el("line").textContent =
    active?.text ||
    (lines.length ? "…" : words.value || "Play the backing track to practice.");
}
words.oninput = () => {
  lines = [];
  for (const line of words.value.split("\n")) {
    const text = line.replace(/\[[^\]]*\]/g, "").trim();
    for (const m of line.matchAll(/\[(\d+):(\d{2}(?:\.\d+)?)\]/g))
      lines.push({ time: +m[1] * 60 + +m[2], text });
  }
  lines.sort((a, b) => a.time - b.time);
  refresh();
};
el("lrc").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  if (file.size > 200000) {
    el("line").textContent = "Choose a lyrics file below 200 KB.";
    return;
  }
  words.value = await file.text();
  words.oninput();
};
el("stamp").onclick = () => {
  const rows = words.value.split("\n");
  const i = rows.findIndex((row) => row.trim() && !row.trim().startsWith("["));
  if (i < 0) return;
  const t = Math.floor(player.currentTime * 100);
  rows[i] =
    "[" +
    String(Math.floor(t / 6000)).padStart(2, "0") +
    ":" +
    ((t % 6000) / 100).toFixed(2).padStart(5, "0") +
    "]" +
    rows[i];
  words.value = rows.join("\n");
  words.oninput();
};
const stage = el("stage");
if (!stage.requestFullscreen) el("fullscreen").hidden = true;
el("fullscreen").onclick = () => stage.requestFullscreen();
export function setBacking(audio) {
  player = audio;
  el("transport").replaceChildren(player);
  player.ontimeupdate = refresh;
  words.oninput();
}
