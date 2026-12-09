import { z } from "zod";
import { ApiCallError, errorResponse } from "@/lib/api";
import { allow } from "@/lib/rate-limit";
import { proxy, readJson, requireSession } from "@/lib/route-auth";

const bodySchema = z.object({
  identifier: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/, "That item is not valid"),
  filename: z.string().min(1).max(300).optional(),
  acknowledged: z.literal(true, { error: "Confirm that you will follow the song's license" }),
});

export async function POST(request: Request) {
  try {
    const { user, token } = await requireSession();
    if (!allow(`discover-import:${user.id}`, 10, 60_000)) {
      throw new ApiCallError(429, "rate_limited", "You are going too fast. Wait a moment and try again.");
    }
    const body = await readJson(request, bodySchema);
    return await proxy("/v1/discover/import", "POST", token, body, 280_000);
  } catch (error) {
    return errorResponse(error);
  }
}
