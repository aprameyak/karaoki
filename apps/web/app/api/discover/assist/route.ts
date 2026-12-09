import { z } from "zod";
import { errorResponse } from "@/lib/api";
import { proxy, readJson, requireSession } from "@/lib/route-auth";

const bodySchema = z.object({
  request: z.string().trim().min(2, "Describe the song you want in a few words").max(300),
});

export async function POST(request: Request) {
  try {
    const { token } = await requireSession();
    const body = await readJson(request, bodySchema);
    return await proxy("/v1/discover/assist", "POST", token, body, 120_000);
  } catch (error) {
    return errorResponse(error);
  }
}
