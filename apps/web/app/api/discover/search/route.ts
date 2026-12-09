import { z } from "zod";
import { ApiCallError, errorResponse } from "@/lib/api";
import { proxy, requireSession } from "@/lib/route-auth";

const querySchema = z.string().trim().min(2).max(120);

export async function GET(request: Request) {
  try {
    const { token } = await requireSession();
    const parsed = querySchema.safeParse(new URL(request.url).searchParams.get("q") ?? "");
    if (!parsed.success) {
      throw new ApiCallError(400, "invalid_request", "Type at least two characters to search");
    }
    return await proxy(`/v1/discover/search?q=${encodeURIComponent(parsed.data)}`, "GET", token);
  } catch (error) {
    return errorResponse(error);
  }
}
