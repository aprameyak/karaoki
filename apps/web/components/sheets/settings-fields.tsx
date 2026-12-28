"use client";

import { Label } from "@/components/ui/input";
import {
  ARRANGEMENTS,
  INSTRUMENTS,
  allowedArrangements,
  type Difficulty,
  type Instrument,
  type SheetSettings,
  type Arrangement,
} from "@/lib/sheet";

export const DEFAULT_SETTINGS: SheetSettings = {
  instrument: "piano",
  difficulty: "medium",
  arrangement: "melody",
  semitones: 0,
  tempo: null,
};

const SELECT = "h-11 w-full rounded-xl border border-line bg-surface-2 px-3 text-sm";

export function SettingsFields({
  value,
  onChange,
}: {
  value: SheetSettings;
  onChange: (next: SheetSettings) => void;
}) {
  const set = (patch: Partial<SheetSettings>) => onChange({ ...value, ...patch });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <Label htmlFor="instrument">Instrument</Label>
        <select
          id="instrument"
          className={SELECT}
          value={value.instrument}
          onChange={(e) => {
            const instrument = e.target.value as Instrument;
            const keep = allowedArrangements(instrument).includes(value.arrangement);
            set({ instrument, arrangement: keep ? value.arrangement : "melody" });
          }}
        >
          {Object.entries(INSTRUMENTS).map(([key, info]) => (
            <option key={key} value={key}>
              {info.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor="difficulty">Difficulty</Label>
        <select
          id="difficulty"
          className={SELECT}
          value={value.difficulty}
          onChange={(e) => set({ difficulty: e.target.value as Difficulty })}
        >
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
        </select>
      </div>
      <div>
        <Label htmlFor="arrangement">Arrangement</Label>
        <select
          id="arrangement"
          className={SELECT}
          value={value.arrangement}
          onChange={(e) => set({ arrangement: e.target.value as Arrangement })}
        >
          {allowedArrangements(value.instrument).map((key) => (
            <option key={key} value={key}>
              {ARRANGEMENTS[key]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor="semitones">Key change (semitones)</Label>
        <select
          id="semitones"
          className={SELECT}
          value={value.semitones}
          onChange={(e) => set({ semitones: Number(e.target.value) })}
        >
          {Array.from({ length: 25 }, (_, i) => i - 12).map((n) => (
            <option key={n} value={n}>
              {n === 0 ? "Original key" : n > 0 ? `Up ${n}` : `Down ${-n}`}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor="tempo">Tempo (beats per minute)</Label>
        <input
          id="tempo"
          type="number"
          min={40}
          max={240}
          placeholder="As recorded"
          className={SELECT}
          value={value.tempo ?? ""}
          onChange={(e) => set({ tempo: e.target.value ? Number(e.target.value) : null })}
        />
      </div>
    </div>
  );
}

/** A tempo outside the allowed range is treated as not set, so half-typed numbers do no harm. */
export function cleanSettings(value: SheetSettings): SheetSettings {
  const tempo = value.tempo && value.tempo >= 40 && value.tempo <= 240 ? Math.round(value.tempo) : null;
  return { ...value, tempo };
}
