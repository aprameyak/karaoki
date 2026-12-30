import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 820 } });
  await page.goto(process.env.STUDIO_URL || "http://127.0.0.1:8136");
  await page.locator("#matches a").first().waitFor();
  assert.match(
    await page.locator("#searchStatus").innerText(),
    /Featured composer/,
  );
  await page.locator("#query").fill("Bach");
  await page.locator("#catalog button").click();
  await page.locator("#matches a").first().waitFor();
  console.log(await page.locator("#searchStatus").innerText());
  assert((await page.locator("#matches a").count()) > 0);
  for (const link of await page.locator("#matches a").all()) {
    assert.match(
      await link.getAttribute("href"),
      /^https:\/\/archive\.org\/details\/[\w.-]+$/,
    );
  }
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  console.log("Catalog search passed");
} finally {
  await browser.close();
}
