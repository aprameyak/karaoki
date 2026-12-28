export type RawNote = [start: number, end: number, pitch: number, strength: number];

export const INSTRUMENTS = {
  piano: { label: "Piano", low: 36, high: 96, written: 0, clef: "treble", program: 0, chords: true },
  guitar: { label: "Guitar", low: 40, high: 76, written: 12, clef: "treble", program: 24, chords: true },
  violin: { label: "Violin", low: 55, high: 93, written: 0, clef: "treble", program: 40, chords: false },
  flute: { label: "Flute", low: 60, high: 96, written: 0, clef: "treble", program: 73, chords: false },
  trumpet: { label: "Trumpet in B♭", low: 54, high: 82, written: 2, clef: "treble", program: 56, chords: false },
  alto_sax: { label: "Alto saxophone", low: 49, high: 80, written: 9, clef: "treble", program: 65, chords: false },
  cello: { label: "Cello", low: 36, high: 72, written: 0, clef: "bass", program: 42, chords: false },
} as const;

export type Instrument = keyof typeof INSTRUMENTS;
export type Difficulty = "easy" | "medium" | "hard";
export type Arrangement = "melody" | "melody_chords" | "two_hands";

export const ARRANGEMENTS: Record<Arrangement, string> = {
  melody: "Melody",
  melody_chords: "Melody and chords",
  two_hands: "Melody and bass line",
};

export interface SheetSettings {
  instrument: Instrument;
  difficulty: Difficulty;
  arrangement: Arrangement;
  semitones: number;
  tempo: number | null;
}

/** Times are in sixteenth notes. Pitches are sounding (concert) MIDI numbers; none means a rest. */
export interface ScoreEvent {
  start: number;
  length: number;
  pitches: number[];
}

export interface Staff {
  clef: "treble" | "bass";
  events: ScoreEvent[];
}

export interface Score {
  staves: Staff[];
}

export const MEASURE = 16;
const GRID: Record<Difficulty, number> = { easy: 4, medium: 2, hard: 1 };
const FLOOR: Record<Difficulty, number> = { easy: 0.4, medium: 0.3, hard: 0.2 };

export function allowedArrangements(instrument: Instrument): Arrangement[] {
  return INSTRUMENTS[instrument].chords ? ["melody", "melody_chords", "two_hands"] : ["melody"];
}

function octaveShift(pitches: number[], low: number, high: number): number {
  let best = 0;
  let bestOutside = Infinity;
  for (const shift of [0, -12, 12, -24, 24, -36, 36]) {
    const outside = pitches.filter((p) => p + shift < low || p + shift > high).length;
    if (outside < bestOutside) [best, bestOutside] = [shift, outside];
  }
  return best;
}

export function fit(pitch: number, low: number, high: number): number {
  let p = pitch;
  while (p < low) p += 12;
  while (p > high) p -= 12;
  return p;
}

function withRests(events: ScoreEvent[], total: number): ScoreEvent[] {
  const out: ScoreEvent[] = [];
  let at = 0;
  for (const event of events) {
    if (event.start > at) out.push({ start: at, length: event.start - at, pitches: [] });
    out.push(event);
    at = event.start + event.length;
  }
  if (at < total) out.push({ start: at, length: total - at, pitches: [] });
  return out;
}

/** The highest note starting on each grid step, held until it ends or the next one starts. */
function melody(notes: RawNote[], unit: number, grid: number, floor: number): ScoreEvent[] {
  const heard = notes.filter((n) => n[3] >= floor);
  const used = heard.length ? heard : notes;
  if (!used.length) return [];
  const origin = Math.min(...used.map((n) => n[0]));
  const slots = new Map<number, { end: number; pitch: number }>();
  for (const [start, end, pitch] of used) {
    const at = Math.round((start - origin) / unit / grid) * grid;
    const until = Math.max(at + grid, Math.round((end - origin) / unit / grid) * grid);
    const current = slots.get(at);
    if (!current || pitch > current.pitch) slots.set(at, { end: until, pitch });
  }
  const starts = [...slots.keys()].sort((a, b) => a - b);
  return starts.map((start, i) => {
    const slot = slots.get(start)!;
    const until = Math.min(slot.end, starts[i + 1] ?? slot.end);
    return { start, length: until - start, pitches: [slot.pitch] };
  });
}

/** The major or minor triad that best explains what sounds in each half measure. */
function chords(notes: RawNote[], unit: number, total: number): { start: number; root: number; tones: number[] }[] {
  if (!notes.length) return [];
  const origin = Math.min(...notes.map((n) => n[0]));
  const heard = new Array<number>(12).fill(0);
  for (const [s, e, pitch] of notes) heard[pitch % 12]! += e - s;
  const key = detectKey(heard);
  const tonic = (key.fifths * 7 + 120) % 12;
  const scale = [0, 2, 4, 5, 7, 9, 11].map((step) => (tonic + step) % 12);
  // A minor key shares its signature with a major one but centers a sixth higher and raises the fifth chord.
  const home = key.minor ? (tonic + 9) % 12 : tonic;
  const out = [];
  for (let start = 0; start < total; start += MEASURE / 2) {
    const from = origin + start * unit;
    const to = from + (MEASURE / 2) * unit;
    const weight = new Array<number>(12).fill(0);
    for (const [s, e, pitch, strength] of notes) {
      const overlap = Math.min(e, to) - Math.max(s, from);
      if (overlap > 0) weight[pitch % 12]! += overlap * strength * (pitch < 60 ? 2 : 1);
    }
    if (!weight.some(Boolean)) continue;
    let best = { score: -1, root: 0, tones: [0, 4, 7] };
    for (let root = 0; root < 12; root++) {
      for (const shape of [[0, 4, 7], [0, 3, 7]]) {
        const dominant = key.minor && root === (home + 7) % 12 && shape[1] === 4;
        if (!dominant && !shape.every((step) => scale.includes((root + step) % 12))) continue;
        const degree = (root - home + 12) % 12;
        const favour = degree === 0 ? 1.25 : degree === 5 || degree === 7 ? 1.15 : 1;
        const score =
          favour * shape.reduce((sum, step, i) => sum + weight[(root + step) % 12]! * (i === 0 ? 1.2 : 1), 0);
        if (score > best.score) best = { score, root, tones: shape };
      }
    }
    out.push({ start, root: best.root, tones: best.tones });
  }
  return out;
}

export function arrange(notes: RawNote[], sourceTempo: number, settings: SheetSettings): Score {
  const info = INSTRUMENTS[settings.instrument];
  const unit = 60 / sourceTempo / 4;
  const grid = GRID[settings.difficulty];
  const line = melody(notes, unit, grid, FLOOR[settings.difficulty]);
  const end = line.length ? line[line.length - 1]!.start + line[line.length - 1]!.length : 0;
  const total = Math.max(1, Math.ceil(end / MEASURE)) * MEASURE;

  const moved = line.map((e) => ({ ...e, pitches: e.pitches.map((p) => p + settings.semitones) }));
  const low = settings.arrangement === "melody" ? info.low : Math.max(info.low, 55);
  const shift = octaveShift(moved.flatMap((e) => e.pitches), low, info.high);
  const top = moved.map((e) => ({ ...e, pitches: e.pitches.map((p) => fit(p + shift, info.low, info.high)) }));
  const staves: Staff[] = [{ clef: info.clef, events: withRests(top, total) }];

  if (settings.arrangement !== "melody" && info.chords) {
    const floor = settings.instrument === "guitar" ? 40 : 36;
    const under = chords(notes, unit, total).map(({ start, root, tones }) => {
      const base = fit(root + settings.semitones + 48, floor, floor + 14);
      let pitches = tones.map((t) => base + t);
      if (settings.arrangement === "two_hands") {
        pitches = settings.difficulty === "hard" ? [base, base + 7] : [base];
      } else if (settings.difficulty === "easy") {
        pitches = [base, base + 7];
      }
      return { start, length: MEASURE / 2, pitches };
    });
    staves.push({ clef: settings.instrument === "piano" ? "bass" : "treble", events: withRests(under, total) });
  }
  return { staves };
}

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const FIFTHS = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];

function correlation(a: number[], b: number[]): number {
  const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
  const [ma, mb] = [mean(a), mean(b)];
  let top = 0;
  let left = 0;
  let right = 0;
  for (let i = 0; i < a.length; i++) {
    top += (a[i]! - ma) * (b[i]! - mb);
    left += (a[i]! - ma) ** 2;
    right += (b[i]! - mb) ** 2;
  }
  return top / (Math.sqrt(left * right) || 1);
}

/** Key signature as a number of sharps (positive) or flats (negative), for sounding pitches. */
export function keySignature(score: Score): number {
  const weight = new Array<number>(12).fill(0);
  for (const staff of score.staves) {
    for (const event of staff.events) for (const p of event.pitches) weight[p % 12]! += event.length;
  }
  return detectKey(weight).fifths;
}

function detectKey(weight: number[]): { fifths: number; minor: boolean } {
  let best = { score: -Infinity, fifths: 0, minor: false };
  for (let tonic = 0; tonic < 12; tonic++) {
    const rotated = weight.map((_, i) => weight[(i + tonic) % 12]!);
    const major = correlation(rotated, MAJOR_PROFILE);
    const minor = correlation(rotated, MINOR_PROFILE);
    if (major > best.score) best = { score: major, fifths: FIFTHS[tonic]!, minor: false };
    if (minor > best.score) best = { score: minor, fifths: FIFTHS[(tonic + 3) % 12]!, minor: true };
  }
  return best;
}

const LENGTHS = [16, 12, 8, 6, 4, 3, 2, 1];
const TYPES: Record<number, [string, boolean]> = {
  16: ["whole", false],
  12: ["half", true],
  8: ["half", false],
  6: ["quarter", true],
  4: ["quarter", false],
  3: ["eighth", true],
  2: ["eighth", false],
  1: ["16th", false],
};

export interface Segment extends ScoreEvent {
  tieStart: boolean;
  tieStop: boolean;
}

/** Events cut at barlines and into lengths that can be written as one note. */
export function segments(events: ScoreEvent[]): Segment[] {
  const out: Segment[] = [];
  for (const event of events) {
    let at = event.start;
    let left = event.length;
    while (left > 0) {
      const room = Math.min(left, MEASURE - (at % MEASURE));
      const length = LENGTHS.find((l) => l <= room)!;
      const sounding = event.pitches.length > 0;
      out.push({
        start: at,
        length,
        pitches: event.pitches,
        tieStop: sounding && at > event.start,
        tieStart: sounding && left > length,
      });
      at += length;
      left -= length;
    }
  }
  return out;
}

const SHARPS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLATS = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

export function spell(midi: number, fifths = 0): { step: string; alter: number; octave: number } {
  const name = (fifths < 0 ? FLATS : SHARPS)[((midi % 12) + 12) % 12]!;
  return { step: name[0]!, alter: name[1] === "#" ? 1 : name[1] === "b" ? -1 : 0, octave: Math.floor(midi / 12) - 1 };
}

export function noteName(midi: number): string {
  const { step, alter, octave } = spell(midi);
  return `${step}${alter === 1 ? "♯" : ""}${octave}`;
}

const escapeXml = (text: string) =>
  text.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);

export function toMusicXml(score: Score, settings: SheetSettings, title: string, composer: string): string {
  const info = INSTRUMENTS[settings.instrument];
  const writtenKey = (() => {
    const raw = keySignature(score) + ((info.written * 7) % 12);
    return ((raw + 18) % 12) - 6;
  })();
  const transpose =
    info.written === 0
      ? ""
      : `<transpose><chromatic>${-info.written}</chromatic></transpose>`;

  const parts = score.staves.map((staff, index) => {
    const clef = staff.clef === "bass" ? "<sign>F</sign><line>4</line>" : "<sign>G</sign><line>2</line>";
    const measures: string[] = [];
    for (const segment of segments(staff.events)) {
      const number = Math.floor(segment.start / MEASURE);
      const [type, dot] = TYPES[segment.length]!;
      const tail = `<type>${type}</type>${dot ? "<dot/>" : ""}`;
      const ties = `${segment.tieStop ? '<tie type="stop"/>' : ""}${segment.tieStart ? '<tie type="start"/>' : ""}`;
      const tied = ties ? `<notations>${ties.replaceAll("<tie ", "<tied ")}</notations>` : "";
      const xml = segment.pitches.length
        ? segment.pitches
            .map((pitch, i) => {
              const { step, alter, octave } = spell(pitch + info.written, writtenKey);
              return `<note>${i ? "<chord/>" : ""}<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ""}<octave>${octave}</octave></pitch><duration>${segment.length}</duration>${ties}${tail}${tied}</note>`;
            })
            .join("")
        : `<note><rest/><duration>${segment.length}</duration>${tail}</note>`;
      measures[number] = (measures[number] ?? "") + xml;
    }
    const attributes = `<attributes><divisions>4</divisions><key><fifths>${writtenKey}</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef>${clef}</clef>${transpose}</attributes>`;
    const body = measures
      .map((m, i) => `<measure number="${i + 1}">${i === 0 ? attributes : ""}${m}</measure>`)
      .join("");
    return `<part id="P${index + 1}">${body}</part>`;
  });

  const list = score.staves
    .map((_, i) => `<score-part id="P${i + 1}"><part-name>${i ? "Accompaniment" : escapeXml(info.label)}</part-name></score-part>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><work><work-title>${escapeXml(title)}</work-title></work><identification><creator type="composer">${escapeXml(composer)}</creator></identification><part-list>${list}</part-list>${parts.join("")}</score-partwise>`;
}

function varLength(value: number): number[] {
  const bytes = [value & 0x7f];
  for (let v = value >> 7; v > 0; v >>= 7) bytes.unshift((v & 0x7f) | 0x80);
  return bytes;
}

const word = (value: number, size: number) =>
  Array.from({ length: size }, (_, i) => (value >> (8 * (size - 1 - i))) & 0xff);

export function toMidi(score: Score, settings: SheetSettings, tempo: number): Uint8Array<ArrayBuffer> {
  const ticks = 120;
  const program = INSTRUMENTS[settings.instrument].program;
  const chunk = (data: number[]) => [0x4d, 0x54, 0x72, 0x6b, ...word(data.length + 4, 4), ...data, 0, 0xff, 0x2f, 0];
  const tracks = score.staves.map((staff, channel) => {
    const moments: { at: number; on: boolean; pitch: number }[] = [];
    for (const event of staff.events) {
      for (const pitch of event.pitches) {
        moments.push({ at: event.start * ticks, on: true, pitch });
        moments.push({ at: (event.start + event.length) * ticks, on: false, pitch });
      }
    }
    moments.sort((a, b) => a.at - b.at || Number(a.on) - Number(b.on));
    const data = channel === 0 ? [0, 0xff, 0x51, 3, ...word(Math.round(60_000_000 / tempo), 3)] : [];
    data.push(0, 0xc0 | channel, program);
    let now = 0;
    for (const m of moments) {
      data.push(...varLength(m.at - now), (m.on ? 0x90 : 0x80) | channel, m.pitch, m.on ? 80 : 0);
      now = m.at;
    }
    return chunk(data);
  });
  const header = [0x4d, 0x54, 0x68, 0x64, ...word(6, 4), ...word(1, 2), ...word(tracks.length, 2), ...word(480, 2)];
  return new Uint8Array([...header, ...tracks.flat()]);
}

/** Every moment the score cursor stops at, in sixteenths. */
export function cursorSteps(score: Score): number[] {
  const starts = score.staves.flatMap((staff) => segments(staff.events).map((s) => s.start));
  return [...new Set(starts)].sort((a, b) => a - b);
}

export function changePitch(score: Score, staff: number, event: number, delta: number): Score {
  return edit(score, staff, event, (e) => ({
    ...e,
    pitches: e.pitches.map((p) => Math.min(108, Math.max(21, p + delta))),
  }));
}

export function removeNote(score: Score, staff: number, event: number): Score {
  return edit(score, staff, event, (e) => ({ ...e, pitches: [] }));
}

export function addNote(score: Score, staff: number, event: number, pitch: number): Score {
  return edit(score, staff, event, (e) => ({ ...e, pitches: [pitch] }));
}

function edit(score: Score, staff: number, event: number, change: (e: ScoreEvent) => ScoreEvent): Score {
  return {
    staves: score.staves.map((s, i) =>
      i === staff ? { ...s, events: s.events.map((e, j) => (j === event ? change(e) : e)) } : s,
    ),
  };
}
