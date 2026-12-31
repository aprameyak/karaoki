const pins = new Map([
  [
    "File:Auld Lang Syne - Nelly Melba (1905).ogg",
    "1b6265f0c449799e732329ef538287c6f28ae369fa1c97aee1c175a003069dca",
  ],
  [
    "File:Evan Williams Dreaming of Home and Mother (1916).ogg",
    "21a5bf1fa0ec35589452fb4c7982260b49d46b515d3c8631b94f904110267d8f",
  ],
  [
    "02.mp3",
    "6481404915d7acfcef3e15f6650adebe9e33932b12e2e25b717949fa62b61966",
  ],
  [
    "03.mp3",
    "15fbe821462539a00c1533620873082bbd02179cb2ec0f163e642a8cf295adbe",
  ],
  [
    "04.mp3",
    "f60396989ae13ec0c6dd46113190eed0bbf3336182e8c35d71c128111be67bde",
  ],
  [
    "05.mp3",
    "6ba789b1089a438d03732f48b0f12a8767da98f6ef0717a896d89a28b24dba39",
  ],
  [
    "06.mp3",
    "868ff4ab9b5d5a12511c9158ae428bb97949f5af68438ffc1c228d9b7ff48cea",
  ],
  [
    "07.mp3",
    "1c688fd2172fe7f4dd8981c8673d03dd58e74406d7c1259dcc4764f77b32502c",
  ],
]);
const album = "cassetteur-open-goldberg-v1";
const options = { credentials: "omit", referrerPolicy: "no-referrer" };

async function metadata(url) {
  const response = await fetch(url, {
    ...options,
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error();
  return response.json();
}

export async function findRecordings(genre) {
  if (genre === "piano") {
    const { metadata: info, files } = await metadata(
      "https://archive.org/metadata/" + album,
    );
    if (
      info.identifier !== album ||
      info.creator !== "Kimiko Ishizaka" ||
      info.licenseurl !== "https://creativecommons.org/publicdomain/zero/1.0/"
    )
      return [];
    return files
      .filter((file) => pins.has(file.name) && file.name.endsWith(".mp3"))
      .map((file) => ({
        key: file.name,
        title: "Variation " + (Number(file.name.slice(0, 2)) - 1),
        source: "https://archive.org/details/" + album,
        url: "https://archive.org/download/" + album + "/" + file.name,
        type: "audio/mpeg",
      }));
  }
  const params = new URLSearchParams({
    action: "query",
    titles: [...pins.keys()].filter((key) => key.startsWith("File:")).join("|"),
    prop: "imageinfo",
    iiprop: "url|size|extmetadata|mime",
    format: "json",
    origin: "*",
  });
  const { query } = await metadata(
    "https://commons.wikimedia.org/w/api.php?" + params,
  );
  const tracks = [];
  for (const { title, imageinfo } of Object.values(query.pages)) {
    const file = imageinfo?.[0];
    if (
      !pins.has(title) ||
      !title.startsWith("File:") ||
      file?.extmetadata?.License?.value !== "pd" ||
      file.extmetadata.Copyrighted?.value !== "False"
    )
      continue;
    const url = new URL(file.url);
    if (
      url.origin !== "https://upload.wikimedia.org" ||
      !url.pathname.startsWith("/wikipedia/commons/") ||
      !url.pathname.endsWith(".ogg")
    )
      continue;
    tracks.push({
      key: title,
      title: title.includes("Melba")
        ? "Auld Lang Syne · Nellie Melba"
        : "Dreaming of Home and Mother · Evan Williams",
      source: "https://commons.wikimedia.org/wiki/" + encodeURIComponent(title),
      url: url.origin + url.pathname,
      type: "audio/ogg",
    });
  }
  return tracks;
}

export async function readRecording(track) {
  const response = await fetch(track.url, {
    ...options,
    signal: AbortSignal.timeout(45000),
  });
  if (!response.ok || Number(response.headers.get("content-length")) > 8000000)
    throw new Error();
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > 8000000) {
      await reader.cancel();
      throw new Error();
    }
    chunks.push(value);
  }
  const file = new File(
    chunks,
    track.title + (track.type === "audio/ogg" ? ".ogg" : ".mp3"),
    { type: track.type },
  );
  const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  if (
    Array.from(new Uint8Array(hash), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("") !== pins.get(track.key)
  )
    throw new Error();
  return file;
}

export function setupRecordings(open, busy) {
  const get = (id) => document.getElementById(id);
  const genre = get("genre");
  const list = get("recordings");
  const rights = get("rights");
  const retry = get("retry");
  let revision = 0;
  async function choose(track) {
    const task = get("task").value;
    busy(true);
    const status = get("status");
    status.textContent = "Checking recording…";
    try {
      open(await readRecording(track));
    } catch {
      status.textContent =
        "Couldn’t verify or load that recording. Try another track.";
      return;
    } finally {
      busy(false);
    }
    if (task === "play") {
      try {
        await get("original").play();
      } catch {
        status.textContent =
          "Press play or choose another format if playback is unavailable.";
      }
    } else get(task).click();
  }
  async function discover(fallback = false) {
    const current = ++revision;
    list.replaceChildren();
    retry.hidden = true;
    rights.textContent = "Checking available recordings…";
    const tracks = await findRecordings(genre.value).catch(() => []);
    if (current !== revision) return;
    if (!tracks.length && fallback) {
      genre.value = "piano";
      return discover();
    }
    if (!tracks.length) {
      retry.hidden = false;
      rights.textContent =
        "No verified recordings available. Try another collection.";
      return;
    }
    rights.textContent =
      genre.value === "voice"
        ? "Public domain · Wikimedia Commons · Historical recordings may have surface noise."
        : "CC0 · Kimiko Ishizaka · Solo piano";
    for (const track of tracks) {
      const button = document.createElement("button");
      button.textContent = track.title;
      button.onclick = () => choose(track);
      const link = document.createElement("a");
      link.href = track.source;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Source";
      link.setAttribute("aria-label", "Source for " + track.title);
      list.append(button, link);
    }
  }
  retry.onclick = genre.onchange = () => discover();
  discover(true);
}
