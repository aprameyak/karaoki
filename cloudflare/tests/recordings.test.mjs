import test from "node:test";
import assert from "node:assert/strict";
import { findRecordings, readRecording } from "../public/recordings.js";

test("only reviewed files in the CC0 release are playable", async (t) => {
  const metadata = {
    identifier: "cassetteur-open-goldberg-v1",
    creator: "Kimiko Ishizaka",
  };
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      metadata,
      files: [{ name: "02.mp3" }, { name: "unknown.mp3" }],
    }),
  );
  assert.deepEqual(await findRecordings("piano"), []);
  metadata.licenseurl = "https://creativecommons.org/publicdomain/zero/1.0/";
  const tracks = await findRecordings("piano");
  assert.deepEqual(
    tracks.map((track) => track.key),
    ["02.mp3"],
  );
});
test("a Commons title alone cannot authorize a recording", async (t) => {
  const file = {
    url: "https://example.org/file.ogg",
    extmetadata: { License: { value: "pd" }, Copyrighted: { value: "False" } },
  };
  const page = {
    title: "File:Auld Lang Syne - Nelly Melba (1905).ogg",
    imageinfo: [file],
  };
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ query: { pages: { 1: page } } }),
  );
  assert.deepEqual(await findRecordings("voice"), []);
  file.url = "https://upload.wikimedia.org/wikipedia/commons/a/a1/test.ogg";
  file.extmetadata.Copyrighted.value = "True";
  assert.deepEqual(await findRecordings("voice"), []);
});
test("reject replaced audio and oversized downloads", async (t) => {
  const track = { key: "02.mp3", type: "audio/mpeg" };
  const headers = {};
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("different bytes", { headers }),
  );
  await assert.rejects(readRecording(track));
  headers["content-length"] = "9000000";
  await assert.rejects(readRecording(track));
});
