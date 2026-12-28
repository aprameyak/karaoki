import { z } from "zod";

export const settingsSchema = z.object({
  instrument: z.enum(["piano", "guitar", "violin", "flute", "trumpet", "alto_sax", "cello"]),
  difficulty: z.enum(["easy", "medium", "hard"]),
  arrangement: z.enum(["melody", "melody_chords", "two_hands"]),
  semitones: z.number().int().min(-12).max(12),
  tempo: z.number().int().min(40).max(240).nullable(),
});
