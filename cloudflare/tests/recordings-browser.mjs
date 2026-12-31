import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 820 } });
  page.on("pageerror", (e) => console.error(e.message));
  await page.goto(process.env.STUDIO_URL || "http://127.0.0.1:8136");
  const tracks = page.locator("#recordings button");
  await tracks.first().waitFor();
  assert.equal(await tracks.count(), 2);
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await tracks.first().click();
  await page.waitForFunction(
    () => document.querySelector("#original").currentTime > 0,
    null,
    { timeout: 60000 },
  );
  console.log("Vocal playback passed");
  await page.locator("#genre").selectOption("piano");
  await tracks.first().waitFor();
  assert.equal(await tracks.count(), 6);
  await page.locator("#task").selectOption("transcribe");
  await page.getByRole("button", { name: "Variation 4", exact: true }).click();
  await page.waitForFunction(
    () => !document.querySelector("#song").disabled,
    null,
    { timeout: 180000 },
  );
  assert(
    await page.locator("#paper svg").count(),
    await page.locator("#status").innerText(),
  );
  console.log("Piano transcription passed");
} finally {
  await browser.close();
}
