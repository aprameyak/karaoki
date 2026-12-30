import { chromium } from "playwright";
import assert from "node:assert/strict";
import { resolve } from "node:path";

const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const width of [375, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 820 } });
    const requests = [];
    page.on("request", (request) => requests.push(request));
    await page.route("https://archive.org/**", (route) => route.abort());
    await page.goto(process.env.STUDIO_URL || "http://127.0.0.1:8136");
    await page.locator("#sample").click();
    await page.locator("#original").waitFor();
    assert(await page.locator("#start").isEnabled());
    assert(await page.locator("#transcribe").isEnabled());
    await page
      .locator("#folder")
      .setInputFiles(resolve("../apps/web/public/demo"));
    await page.locator("#filter").fill("instrumental");
    assert.equal(await page.locator("#picks button").count(), 1);
    await page.locator("#picks button").click();
    assert.equal(
      await page.locator("#song").evaluate((input) => input.files[0].name),
      "after-instrumental.mp3",
    );
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert(
      !requests.some(
        (request) =>
          request.url().includes("instrumental") ||
          request.postData()?.includes("instrumental") ||
          (request.postDataBuffer() && !request.url().endsWith("/cdn-cgi/rum")),
      ),
    );
    await page.close();
  }
  console.log("Practice track and local library passed");
} finally {
  await browser.close();
}
