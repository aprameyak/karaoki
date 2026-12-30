import { chromium } from "playwright";
import assert from "node:assert/strict";
import { wav } from "../wav.mjs";

const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 750 } });
  page.on("pageerror", (error) => console.error(error.message));
  const writes = [];
  page.on("request", (req) => {
    if (req.method() === "GET") return;
    const url = new URL(req.url());
    if (
      url.origin === "https://karaoki.aprameyakannan.com" &&
      url.pathname === "/cdn-cgi/rum" &&
      !url.search &&
      req.method() === "POST" &&
      req.postDataBuffer().length < 10000 &&
      req.postDataJSON().pageloadId
    )
      return;
    writes.push([req.method(), url.origin, url.pathname]);
  });
  await page.goto(process.env.STUDIO_URL || "http://127.0.0.1:8136");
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
  assert.equal(
    await page.locator("#tracks audio, #transport audio").count(),
    2,
  );
  await page.locator("#speed").selectOption("0.75");
  const outputs = await page
    .locator("#tracks audio, #transport audio")
    .evaluateAll(async (players) => {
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
  await page.locator("#words").fill("First line");
  await page.locator("#stamp").click();
  assert.equal(await page.locator("#line").textContent(), "First line");
  assert.match(await page.locator("#words").inputValue(), /^\[00:00/);
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      const source = context.createOscillator();
      const destination = context.createMediaStreamDestination();
      source.connect(destination);
      source.start();
      return destination.stream;
    };
  });
  await page.locator("#record").click();
  await page.locator("#downloadMix").waitFor({ timeout: 10000 });
  assert(
    await page
      .locator("#mix")
      .evaluate(async (p) => (await (await fetch(p.src)).blob()).size > 44),
  );
  await page.locator("#voiceScore").click();
  await page.waitForFunction(
    () => !document.getElementById("song").disabled,
    null,
    { timeout: 60000 },
  );
  assert.match(
    await page.locator("#status").textContent(),
    /Sheet music ready|No clear notes/,
  );
  assert.deepEqual(writes, []);
  console.log(
    "Verified both stereo tracks, speed, cancellation, invalid input and no uploads.",
  );
} finally {
  await browser.close();
}
