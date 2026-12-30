const form = document.getElementById("catalog");
const results = document.getElementById("matches");
const message = document.getElementById("searchStatus");

const discover = document.getElementById("discover");
const composers = [
  "Bach",
  "Mozart",
  "Chopin",
  "Beethoven",
  "Vivaldi",
  "Schubert",
];
let index = Math.floor(Date.now() / 86400000);
let request;

form.onsubmit = (event) => {
  event.preventDefault();
  search(form.elements.query.value);
};
discover.onclick = () => search(composers[index++ % composers.length], true);

async function search(query, suggestion = false) {
  request?.abort();
  const controller = new AbortController();
  request = controller;
  const terms = query.match(/[\p{L}\p{N}]+/gu)?.slice(0, 8);
  results.replaceChildren();
  if (!terms?.length) {
    message.textContent = "Enter a title or artist.";
    return;
  }
  const words = terms.map((word) => '"' + word + '"').join(" AND ");
  const params = new URLSearchParams({
    q:
      "mediatype:audio AND licenseurl:(*publicdomain*) AND (title:(" +
      words +
      ") OR creator:(" +
      words +
      "))",
    "fl[]": "identifier,title,creator,licenseurl",
    rows: "15",
    output: "json",
  });
  const timeout = setTimeout(() => controller.abort(), 15000);
  message.textContent = "Searching Internet Archive…";
  try {
    const response = await fetch(
      "https://archive.org/advancedsearch.php?" + params,
      {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
      },
    );
    if (!response.ok) throw new Error();
    const {
      response: { docs },
    } = await response.json();
    if (request !== controller) return;
    for (const { identifier, title, creator, licenseurl } of docs) {
      if (
        !/^[a-z0-9][a-z0-9._-]{0,99}$/i.test(identifier) ||
        typeof title !== "string"
      )
        continue;
      const license =
        /^https?:\/\/(?:www\.)?creativecommons\.org\/publicdomain\/(zero|mark)\/1\.0\/?$/i.exec(
          licenseurl,
        );
      if (!license) continue;
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = "https://archive.org/details/" + identifier;
      link.rel = "noopener noreferrer";
      link.target = "_blank";
      link.textContent = title;
      const artist = Array.isArray(creator) ? creator.join(", ") : creator;
      const label =
        license[1].toLowerCase() === "zero" ? "CC0" : "Public Domain Mark";
      item.append(
        link,
        document.createTextNode(
          " · " + [artist, label].filter(Boolean).join(" · "),
        ),
      );
      results.append(item);
      if (results.children.length === 6) break;
    }
    message.textContent = results.children.length
      ? (suggestion ? "Featured composer · " + query + ". " : "") +
        "Links open on Internet Archive. Check the rights before using a recording."
      : "No matching records with a CC0 or public domain label.";
  } catch {
    if (request !== controller) return;
    message.textContent =
      "Internet Archive is unavailable. You can still open a local file.";
  } finally {
    clearTimeout(timeout);
  }
}

discover.click();
