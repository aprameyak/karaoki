"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { MEASURE, addNote, changePitch, noteName, removeNote, type Score } from "@/lib/sheet";

const LENGTH_NAMES: Record<number, string> = { 1: "16th", 2: "8th", 4: "quarter", 8: "half", 16: "whole" };

export function NoteEditor({ score, onChange }: { score: Score; onChange: (next: Score) => void }) {
  const [measure, setMeasure] = useState(0);
  const [picked, setPicked] = useState<{ staff: number; event: number } | null>(null);
  const measures = Math.max(
    1,
    ...score.staves.map((s) => Math.ceil(Math.max(0, ...s.events.map((e) => e.start + e.length)) / MEASURE)),
  );
  const current = Math.min(measure, measures - 1);
  const event = picked ? score.staves[picked.staff]?.events[picked.event] : undefined;
  const apply = (change: (s: Score, staff: number, index: number) => Score) =>
    picked && onChange(change(score, picked.staff, picked.event));

  return (
    <section aria-label="Note editor" className="space-y-3 rounded-xl border border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Edit notes</h2>
        <div className="flex items-center gap-2 text-sm">
          <Button
            size="sm"
            variant="outline"
            disabled={current === 0}
            onClick={() => {
              setMeasure(current - 1);
              setPicked(null);
            }}
          >
            Previous
          </Button>
          <span>
            Bar {current + 1} of {measures}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={current >= measures - 1}
            onClick={() => {
              setMeasure(current + 1);
              setPicked(null);
            }}
          >
            Next
          </Button>
        </div>
      </div>

      {score.staves.map((staff, s) => (
        <div key={s} className="flex flex-wrap gap-2">
          {staff.events.map((e, i) => {
            if (e.start >= (current + 1) * MEASURE || e.start + e.length <= current * MEASURE) return null;
            const label = e.pitches.length ? e.pitches.map(noteName).join(" ") : "rest";
            return (
              <Button
                key={i}
                size="sm"
                variant={picked?.staff === s && picked.event === i ? "secondary" : "outline"}
                aria-pressed={picked?.staff === s && picked.event === i}
                onClick={() => setPicked({ staff: s, event: i })}
              >
                {label}
                <span className="text-xs text-muted">{LENGTH_NAMES[e.length] ?? `${e.length}/16`}</span>
              </Button>
            );
          })}
        </div>
      ))}

      {event && (
        <div className="flex flex-wrap gap-2">
          {event.pitches.length ? (
            <>
              {(
                [
                  ["Up", 1],
                  ["Down", -1],
                  ["Octave up", 12],
                  ["Octave down", -12],
                ] as const
              ).map(([label, delta]) => (
                <Button key={label} size="sm" onClick={() => apply((s, a, b) => changePitch(s, a, b, delta))}>
                  {label}
                </Button>
              ))}
              <Button size="sm" variant="danger" onClick={() => apply(removeNote)}>
                Make it a rest
              </Button>
            </>
          ) : (
            <Button size="sm" onClick={() => apply((s, a, b) => addNote(s, a, b, picked!.staff ? 48 : 72))}>
              Add a note
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
