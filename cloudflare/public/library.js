import { setupRecordings } from "./recordings.js";
export function setupLibrary(song, busy) {
  const get = (id) => document.getElementById(id);
  const folder = get("folder");
  const filter = get("filter");
  const status = get("libraryStatus");
  const picks = get("picks");
  let tracks = [];
  let offset = 0;

  function open(file) {
    const transfer = new DataTransfer();
    transfer.items.add(file);
    song.files = transfer.files;
    song.dispatchEvent(new Event("change"));
    get("original").scrollIntoView({ block: "center" });
  }

  setupRecordings(open, busy);

  get("sample").onclick = async () => {
    busy(true);
    status.textContent = "Loading practice track…";
    try {
      const response = await fetch("/practice.mp3", {
        signal: AbortSignal.timeout(15000),
      });
      if (
        !response.ok ||
        !response.headers.get("content-type")?.startsWith("audio/")
      )
        throw new Error();
      open(
        new File([await response.blob()], "Practice track.mp3", {
          type: "audio/mpeg",
        }),
      );
      render();
    } catch {
      status.textContent = "Couldn’t load the practice track. Try again.";
    } finally {
      busy(false);
    }
  };

  function render() {
    const query = filter.value.trim().toLowerCase();
    const matches = tracks.filter((file) =>
      file.name.toLowerCase().includes(query),
    );
    picks.replaceChildren();
    if (offset >= matches.length) offset = 0;
    for (const file of matches.slice(offset, offset + 4)) {
      const button = document.createElement("button");
      button.textContent = file.name;
      button.title = file.webkitRelativePath;
      button.onclick = () => open(file);
      picks.append(button);
    }
    get("more").hidden = matches.length <= 4;
    status.textContent = tracks.length
      ? matches.length +
        (matches.length === 1 ? " match" : " matches") +
        " · Files stay on this device."
      : "";
  }

  get("connect").hidden = !("webkitdirectory" in folder);
  get("connect").onclick = () => folder.click();
  folder.onchange = () => {
    tracks = Array.from(folder.files).filter(
      (file) =>
        file.size > 0 &&
        file.size <= 60000000 &&
        /\.(mp3|wav|ogg|flac|m4a|aac|opus|webm)$/i.test(file.name),
    );
    folder.value = filter.value = "";
    offset = 0;
    get("collection").hidden = !tracks.length;
    render();
    if (!tracks.length)
      status.textContent = "No supported audio files under 60 MB found.";
  };
  filter.oninput = () => {
    offset = 0;
    render();
  };
  get("more").onclick = () => {
    offset += 4;
    render();
  };
}
