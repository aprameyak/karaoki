import { chromium } from "playwright";
import assert from "node:assert/strict";
import { wav } from "../wav.mjs";

const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 750 } });
  page.on("pageerror", (error) => console.error(error.message));
  const writes = [];
  page.on("request", (req) => {
    if (req.method() !== "GET") writes.push(req.method());
  });
  await page.goto("http://127.0.0.1:8136");
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const input = page.locator("#song");
  await input.setInputFiles({
    name: "bad.wav",
    mimeType: "audio/wav",
    buffer: Buffer.from("invalid"),
  });
  await page.locator("#start").click();
  await page.getByText(/Could not read/).waitFor();
  const samples = Float32Array.from(
    { length: 88200 },
    (_, i) => 0.2 * Math.sin(i * 0.1),
  );
  const buffer = Buffer.from(await wav(samples, samples).arrayBuffer());
  await input.setInputFiles({
    name: "tone.wav",
    mimeType: "audio/wav",
    buffer,
  });
  await page.locator("#start").click();
  await page.locator("#cancel").click();
  await page.getByText("Cancelled.").waitFor();
  await page.locator("#start").click();
  await page
    .getByText(/Tracks ready|Separation failed|Could not start/)
    .waitFor({ timeout: 240000 });
  console.log(await page.locator("#status").textContent());
  assert.equal(await page.locator("audio").count(), 2);
  await page.locator("#speed").selectOption("0.75");
  const outputs = await page.locator("audio").evaluateAll(async (players) => {
    const context = new OfflineAudioContext(2, 1, 44100);
    return Promise.all(
      players.map(async (player) => {
        const data = await (await fetch(player.src)).arrayBuffer();
        const audio = await context.decodeAudioData(data);
        return [
          audio.length,
          audio.numberOfChannels,
          player.playbackRate,
          audio.getChannelData(0).some((x) => x !== 0),
        ];
      }),
    );
  });
  assert.deepEqual(outputs, Array(2).fill([88200, 2, 0.75, true]));
  assert.deepEqual(writes, []);
  console.log(
    "Verified both stereo tracks, speed, cancellation, invalid input and no uploads.",
  );
} finally {
  await browser.close();
}
