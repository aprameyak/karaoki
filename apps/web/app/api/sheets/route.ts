import { z } from "zod";
import { ApiCallError, errorResponse } from "@/lib/api";
import { allow } from "@/lib/rate-limit";
import { proxy, readJson, requireSession } from "@/lib/route-auth";
import { settingsSchema } from "@/lib/sheet-settings";

const createSchema = z.object({ workId: z.uuid(), settings: settingsSchema });

export async function GET() {
  try {
    const { token } = await requireSession();
    return await proxy("/v1/sheets", "GET", token);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user, token } = await requireSession();
    if (!allow(`sheet-create:${user.id}`, 6, 60_000)) {
      throw new ApiCallError(429, "rate_limited", "You are going too fast. Wait a moment and try again.");
    }
    const body = await readJson(request, createSchema);
    return await proxy("/v1/sheets", "POST", token, body, 120_000);
  } catch (error) {
    return errorResponse(error);
  }
}
