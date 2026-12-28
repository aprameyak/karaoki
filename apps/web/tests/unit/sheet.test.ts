// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  MEASURE,
  arrange,
  changePitch,
  cursorSteps,
  keySignature,
  removeNote,
  segments,
  toMidi,
  toMusicXml,
  type RawNote,
  type SheetSettings,
} from "@/lib/sheet";

const base: SheetSettings = { instrument: "piano", difficulty: "medium", arrangement: "melody", semitones: 0, tempo: null };
const scale: RawNote[] = [60, 62, 64, 65, 67, 69, 71, 72].map((p, i) => [i * 0.5, (i + 1) * 0.5, p, 0.8]);
const pitches = (notes: ReturnType<typeof arrange>, staff = 0) =>
  notes.staves[staff]!.events.flatMap((e) => e.pitches);

describe("arrange", () => {
  it("writes a scale as quarter notes over two bars", () => {
    const score = arrange(scale, 120, base);
    expect(pitches(score)).toEqual([60, 62, 64, 65, 67, 69, 71, 72]);
    expect(score.staves[0]!.events.map((e) => e.length)).toEqual(Array(8).fill(4));
    expect(keySignature(score)).toBe(0);
  });

  it("keeps the top note when several start together and fills gaps with rests", () => {
    const score = arrange([[0, 0.5, 60, 0.9], [0, 0.5, 67, 0.9], [1.5, 2, 64, 0.9]], 120, base);
    expect(score.staves[0]!.events.map((e) => e.pitches)).toEqual([[67], [], [64]]);
    const total = score.staves[0]!.events.reduce((sum, e) => sum + e.length, 0);
    expect(total % MEASURE).toBe(0);
  });

  it("transposes and keeps every note in the instrument's range", () => {
    expect(pitches(arrange(scale, 120, { ...base, semitones: 2 }))[0]).toBe(62);
    const cello = arrange(scale.map((n) => [n[0], n[1], n[2] + 36, n[3]] as RawNote), 120, { ...base, instrument: "cello" });
    expect(Math.max(...pitches(cello))).toBeLessThanOrEqual(72);
  });

  it("adds a second staff for chords only where the instrument can play them", () => {
    expect(arrange(scale, 120, { ...base, arrangement: "melody_chords" }).staves).toHaveLength(2);
    expect(arrange(scale, 120, { ...base, instrument: "flute", arrangement: "melody_chords" }).staves).toHaveLength(1);
    const bass = arrange(scale, 120, { ...base, arrangement: "two_hands" });
    expect(bass.staves[1]!.events.every((e) => e.pitches.length <= 1)).toBe(true);
  });

  it("only harmonizes with chords from the key", () => {
    const tune = [64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64, 64, 62, 62];
    const score = arrange(tune.map((p, i) => [i * 0.5, (i + 1) * 0.5, p, 0.8] as RawNote), 120, {
      ...base,
      arrangement: "melody_chords",
    });
    const classes = pitches(score, 1).map((p) => p % 12);
    expect(classes.every((c) => [0, 2, 4, 5, 7, 9, 11].includes(c))).toBe(true);
    expect(pitches({ staves: [{ clef: "bass", events: score.staves[1]!.events.slice(0, 1) }] }).map((p) => p % 12)).toEqual([0, 4, 7]);
  });

  it("does not pick a key that a note in the tune contradicts", () => {
    const tune = [64, 64, 65, 67, 67, 65, 64, 62];
    expect(keySignature(arrange(tune.map((p, i) => [i * 0.5, (i + 1) * 0.5, p, 0.8] as RawNote), 120, base))).toBe(0);
  });

  it("copes with no notes", () => {
    expect(arrange([], 100, base).staves[0]!.events).toEqual([{ start: 0, length: MEASURE, pitches: [] }]);
  });
});

describe("notation", () => {
  it("ties a note that crosses a barline", () => {
    const parts = segments([{ start: 12, length: 8, pitches: [60] }]);
    expect(parts.map((p) => [p.start, p.length, p.tieStart, p.tieStop])).toEqual([
      [12, 4, true, false],
      [16, 4, false, true],
    ]);
  });

  it("writes well formed MusicXML for a transposing instrument", () => {
    const settings: SheetSettings = { ...base, instrument: "trumpet" };
    const xml = toMusicXml(arrange(scale, 120, settings), settings, "Ode & <Joy>", "Beethoven");
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    expect(doc.querySelector("parsererror")).toBeNull();
    expect(doc.querySelector("work-title")!.textContent).toBe("Ode & <Joy>");
    expect(doc.querySelector("fifths")!.textContent).toBe("2");
    expect(doc.querySelector("chromatic")!.textContent).toBe("-2");
    for (const measure of doc.querySelectorAll("measure")) {
      const beats = [...measure.querySelectorAll("duration")].reduce((s, d) => s + Number(d.textContent), 0);
      expect(beats).toBe(MEASURE);
    }
  });

  it("writes a MIDI file with a track for each staff", () => {
    const midi = toMidi(arrange(scale, 120, { ...base, arrangement: "melody_chords" }), base, 120);
    const text = String.fromCharCode(...midi);
    expect(text.startsWith("MThd")).toBe(true);
    expect(text.split("MTrk")).toHaveLength(3);
    expect([...midi.slice(10, 12)]).toEqual([0, 2]);
  });

  it("edits one note without touching the original", () => {
    const score = arrange(scale, 120, base);
    expect(pitches(changePitch(score, 0, 0, 1))[0]).toBe(61);
    expect(pitches(removeNote(score, 0, 0))).toHaveLength(7);
    expect(pitches(score)[0]).toBe(60);
    expect(cursorSteps(score)).toEqual([0, 4, 8, 12, 16, 20, 24, 28]);
  });
});
