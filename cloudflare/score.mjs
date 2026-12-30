import { OpenSheetMusicDisplay } from "opensheetmusicdisplay";
import { Midi } from "@tonejs/midi";
import { instruments, melody, musicXML, nameOf } from "./notation.mjs";

export function midiFile(notes, bpm, instrument) {
  const midi = new Midi();
  midi.header.setTempo(bpm);
  const track = midi.addTrack();
  track.instrument.number = instruments[instrument][0];
  const unit = midi.header.ppq / 4;
  for (const note of notes)
    for (const pitch of [note.pitch, ...note.chord])
      track.addNote({
        midi: pitch,
        ticks: note.start * unit,
        durationTicks: note.length * unit,
        velocity: 0.8,
      });
  return midi.toArray();
}
export { OpenSheetMusicDisplay, instruments, melody, musicXML, nameOf };
