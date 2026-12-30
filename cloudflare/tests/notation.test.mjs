import { test } from "node:test";
import assert from "node:assert/strict";
import { melody, musicXML, nameOf } from "../notation.mjs";

test("keeps the stronger simultaneous note and ends it at the next onset", () => {
  const notes = melody(
    [
      {
        pitchMidi: 69,
        startTimeSeconds: 0,
        durationSeconds: 2,
        amplitude: 0.9,
      },
      {
        pitchMidi: 81,
        startTimeSeconds: 0,
        durationSeconds: 1,
        amplitude: 0.3,
      },
      {
        pitchMidi: 71,
        startTimeSeconds: 0.5,
        durationSeconds: 0.5,
        amplitude: 0.8,
      },
    ],
    120,
    0,
    2,
  );
  assert.equal(notes.length, 2);
  assert.equal(nameOf(notes[0].pitch), "A4");
  assert.equal(notes[0].length, 4);
  assert.equal(notes[1].start, 4);
});

test("pads rests, ties across a bar and transposes written trumpet pitches", () => {
  const xml = musicXML(
    [{ pitch: 60, start: 12, length: 8 }],
    100,
    "B♭ trumpet",
  );
  assert.match(xml, /<step>D<\/step>/);
  assert.match(xml, /<chromatic>-2<\/chromatic>/);
  assert.equal(xml.match(/<measure /g).length, 2);
  assert.match(xml, /<tie type="start"/);
  assert.match(xml, /<tie type="stop"/);
  const durations = [...xml.matchAll(/<duration>(\d+)<\/duration>/g)];
  assert.equal(
    durations.reduce((sum, m) => sum + Number(m[1]), 0),
    32,
  );
});
