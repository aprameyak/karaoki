import { chromium } from "playwright";
import assert from "node:assert/strict";
import { wav } from "../wav.mjs";
import { readFile } from "node:fs/promises";

const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 760 } });
  page.on("pageerror", (e) => console.error(e.stack));
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text().slice(0, 450));
  });
  await page.goto(process.env.STUDIO_URL || "http://127.0.0.1:8136");
  const samples = Float32Array.from(
    { length: 176400 },
    (_, i) => 0.35 * Math.sin((2 * Math.PI * 440 * i) / 44100),
  );
  const buffer = Buffer.from(await wav(samples, samples).arrayBuffer());
  await page
    .locator("#song")
    .setInputFiles({ name: "Tone.wav", mimeType: "audio/wav", buffer });
  await page.locator("#transcribe").click();
  await page.waitForFunction(
    () => !document.getElementById("song").disabled,
    null,
    { timeout: 60000 },
  );
  console.log(await page.locator("#status").textContent());
  assert(await page.locator("#paper svg").count());
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const before = await page.locator("#note option").first().textContent();
  console.log(before);
  await page.locator("#raise").click();
  await page.waitForFunction(
    (old) => document.querySelector("#note option").textContent !== old,
    before,
  );
  await page.locator("#instrument").selectOption("Cello");
  await page.waitForFunction(async () =>
    (await (await fetch(document.querySelector("#xml").href)).text()).includes(
      "Cello",
    ),
  );
  for (const id of ["xml", "midi"]) {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("#" + id).click(),
    ]);
    const bytes = await readFile(await download.path());
    assert(bytes.toString().startsWith(id === "xml" ? "<?xml" : "MThd"));
  }
  await page.locator("#listen").click();
  await page.getByText("Stop melody").waitFor();
  await page.locator("#listen").click();
  const pdf = await page.pdf();
  assert(pdf.toString().startsWith("%PDF"));
  console.log(
    "Sheet, playback, pitch editing, instrument, MusicXML, MIDI and PDF checks passed",
  );
} finally {
  await browser.close();
}
