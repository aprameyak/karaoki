import { z } from "zod";
import { errorResponse } from "@/lib/api";
import { parseId, proxy, readJson, requireSession } from "@/lib/route-auth";
import { settingsSchema } from "@/lib/sheet-settings";

const eventSchema = z.object({
  start: z.number().int().min(0),
  length: z.number().int().min(1),
  pitches: z.array(z.number().int().min(0).max(127)).max(8),
});
const saveSchema = z.object({
  settings: settingsSchema,
  score: z
    .object({
      staves: z.array(z.object({ clef: z.enum(["treble", "bass"]), events: z.array(eventSchema).max(5000) })).max(2),
    })
    .nullable(),
});

type Params = { params: Promise<{ id: string }> };

export async function GET(_: Request, { params }: Params) {
  try {
    const { token } = await requireSession();
    return await proxy(`/v1/sheets/${parseId((await params).id)}`, "GET", token);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request, { params }: Params) {
  try {
    const { token } = await requireSession();
    const id = parseId((await params).id);
    const body = await readJson(request, saveSchema);
    return await proxy(`/v1/sheets/${id}`, "POST", token, body);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(_: Request, { params }: Params) {
  try {
    const { token } = await requireSession();
    return await proxy(`/v1/sheets/${parseId((await params).id)}`, "DELETE", token);
  } catch (error) {
    return errorResponse(error);
  }
}
