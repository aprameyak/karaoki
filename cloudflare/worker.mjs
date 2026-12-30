import { verifyToken } from "@clerk/backend";

const options = { headers: { "Cache-Control": "no-store" } };
const reply = (status) => new Response(null, { ...options, status });

export default {
  async fetch(request, env) {
    const { pathname, origin } = new URL(request.url);
    const enabled = env.CLERK_PUBLISHABLE_KEY && env.CLERK_JWT_KEY && env.DB;
    if (pathname === "/api/config" && request.method === "GET") {
      return Response.json(
        { key: enabled ? env.CLERK_PUBLISHABLE_KEY : null },
        options,
      );
    }
    if (pathname !== "/api/speed") return reply(404);
    if (!enabled) return reply(503);
    if (!["GET", "PUT"].includes(request.method)) return reply(405);
    const token = request.headers
      .get("Authorization")
      ?.match(/^Bearer (\S+)$/)?.[1];
    if (!token) return reply(401);
    const key = request.headers.get("CF-Connecting-IP") || "unknown";
    if (!(await env.LIMIT.limit({ key })).success) return reply(429);
    let user;
    try {
      const claims = await verifyToken(token, {
        jwtKey: env.CLERK_JWT_KEY,
        authorizedParties: [origin],
      });
      if (!claims.sub || claims.azp !== origin || claims.sts === "pending")
        return reply(401);
      user = claims.sub;
    } catch {
      return reply(401);
    }
    if (request.method === "GET") {
      const row = await env.DB.prepare(
        "SELECT speed FROM preferences WHERE user_id = ?",
      )
        .bind(user)
        .first();
      return Response.json({ speed: row?.speed ?? 1 }, options);
    }
    if (
      request.headers.get("Content-Length") > 32 ||
      !request.headers.get("Content-Length")
    )
      return reply(400);
    const speed = Number(await request.text());
    if (![0.5, 0.75, 1, 1.25, 1.5].includes(speed)) return reply(400);
    await env.DB.prepare(
      "INSERT OR REPLACE INTO preferences (user_id, speed) VALUES (?, ?)",
    )
      .bind(user, speed)
      .run();
    return reply(204);
  },
};
