import { cursorSteps, type Score } from "@/lib/sheet";

/** Plays the score with plain oscillators and reports each cursor step. Returns a stop function. */
export function play(score: Score, tempo: number, onStep: (index: number) => void, onEnd: () => void) {
  const audio = new AudioContext();
  const unit = 60 / tempo / 4;
  const begin = audio.currentTime + 0.1;
  let length = 0;

  for (const staff of score.staves) {
    for (const event of staff.events) {
      const from = begin + event.start * unit;
      const to = from + event.length * unit;
      length = Math.max(length, event.start + event.length);
      for (const pitch of event.pitches) {
        const tone = audio.createOscillator();
        const gain = audio.createGain();
        tone.type = "triangle";
        tone.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
        gain.gain.setValueAtTime(0, from);
        gain.gain.linearRampToValueAtTime(0.18 / event.pitches.length, from + 0.01);
        gain.gain.setValueAtTime(0.14 / event.pitches.length, Math.max(from + 0.01, to - 0.04));
        gain.gain.linearRampToValueAtTime(0, to);
        tone.connect(gain).connect(audio.destination);
        tone.start(from);
        tone.stop(to);
      }
    }
  }

  const timers = cursorSteps(score).map((step, i) => setTimeout(() => onStep(i), (0.1 + step * unit) * 1000));
  let done = false;
  const stop = () => {
    if (done) return;
    done = true;
    timers.forEach(clearTimeout);
    void audio.close();
  };
  timers.push(
    setTimeout(() => {
      stop();
      onEnd();
    }, (0.3 + length * unit) * 1000),
  );
  return stop;
}
