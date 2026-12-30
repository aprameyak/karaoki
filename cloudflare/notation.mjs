const pitches = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
];

export function nameOf(pitch) {
  return pitches[pitch % 12] + (Math.floor(pitch / 12) - 1);
}

export function melody(notes, bpm, shift, grid, voices = 1) {
  const slots = new Map();
  const units = (bpm * 4) / 60;
  for (const note of notes) {
    const start = Math.max(
      0,
      Math.round((note.startTimeSeconds * units) / grid) * grid,
    );
    const pitch = note.pitchMidi + shift;
    if (pitch < 0 || pitch > 127) continue;
    const length = Math.max(
      grid,
      Math.round((note.durationSeconds * units) / grid) * grid,
    );
    const group = slots.get(start) ?? [];
    group.push({ start, pitch, length, strength: note.amplitude });
    slots.set(start, group);
  }
  const line = [...slots.values()]
    .map((group) => {
      group.sort((a, b) => b.strength - a.strength);
      const [first, ...others] = group;
      const chord = [...new Set(others.map((n) => n.pitch))]
        .filter((p) => p !== first.pitch)
        .slice(0, voices - 1);
      return { ...first, chord };
    })
    .sort((a, b) => a.start - b.start);
  for (let i = 1; i < line.length; i++) {
    line[i - 1].length = Math.min(
      line[i - 1].length,
      line[i].start - line[i - 1].start,
    );
  }
  return line;
}

export const instruments = {
  Piano: [0, 0],
  Guitar: [24, 12],
  Violin: [40, 0],
  Flute: [73, 0],
  "B♭ trumpet": [56, 2],
  "E♭ alto sax": [65, 9],
  Cello: [42, 0],
};

export function musicXML(notes, bpm, instrument) {
  const offset = instruments[instrument][1];
  const clef =
    instrument === "Cello"
      ? "<sign>F</sign><line>4</line>"
      : "<sign>G</sign><line>2</line>";
  let xml =
    '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>' +
    instrument +
    '</part-name></score-part></part-list><part id="P1">';
  let cursor = 0;
  function append(count, pitchesAtBeat = [undefined]) {
    let previous = false;
    while (count > 0) {
      if (cursor % 16 === 0)
        xml += '<measure number="' + (1 + cursor / 16) + '">';
      if (cursor === 0) {
        xml +=
          "<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef>" +
          clef +
          "</clef>";
        if (offset)
          xml +=
            "<transpose><chromatic>" + -offset + "</chromatic></transpose>";
        xml +=
          "</attributes><direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>" +
          bpm +
          '</per-minute></metronome></direction-type><sound tempo="' +
          bpm +
          '"/></direction>';
      }
      const duration = [16, 8, 4, 2, 1].find(
        (d) => count >= d && cursor % d === 0,
      );
      const type = ["16th", "eighth", "quarter", "half", "whole"][
        Math.log2(duration)
      ];
      for (const [index, pitch] of pitchesAtBeat.entries()) {
        const ties = [];
        xml += "<note>";
        if (index) xml += "<chord/>";
        if (pitch === undefined) xml += "<rest/>";
        else {
          const written = pitch + offset;
          const name = pitches[written % 12];
          xml +=
            "<pitch><step>" +
            name[0] +
            "</step>" +
            (name.length === 2 ? "<alter>1</alter>" : "") +
            "<octave>" +
            (Math.floor(written / 12) - 1) +
            "</octave></pitch>";
          if (previous) ties.push("stop");
          if (count > duration) ties.push("start");
        }
        xml += "<duration>" + duration + "</duration>";
        for (const tie of ties) xml += '<tie type="' + tie + '"/>';
        xml += "<type>" + type + "</type>";
        if (ties.length)
          xml +=
            "<notations>" +
            ties.map((t) => '<tied type="' + t + '"/>').join("") +
            "</notations>";
        xml += "</note>";
      }
      cursor += duration;
      count -= duration;
      previous = true;
      if (cursor % 16 === 0) xml += "</measure>";
    }
  }
  for (const note of notes) {
    append(note.start - cursor);
    append(note.length, [note.pitch, ...(note.chord ?? [])]);
  }
  if (cursor % 16) append(16 - (cursor % 16));
  return xml + "</part></score-partwise>";
}
