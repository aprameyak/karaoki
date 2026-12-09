import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  user: { id: "11111111-1111-4111-8111-111111111111" } as { id: string } | null,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: state.user } }),
      getSession: async () => ({ data: { session: { access_token: "token-abc" } } }),
    },
  }),
}));

import { POST as assistSongs } from "@/app/api/discover/assist/route";
import { POST as importSong } from "@/app/api/discover/import/route";
import { GET as searchSongs } from "@/app/api/discover/search/route";
import { resetRateLimits } from "@/lib/rate-limit";

function mockApi(status = 200, body: unknown = { ok: true }) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify(body), { status }));
}

function search(q: string | null) {
  const url = new URL("http://localhost/api/discover/search");
  if (q !== null) url.searchParams.set("q", q);
  return searchSongs(new Request(url));
}

function importRequest(body: unknown) {
  return importSong(
    new Request("http://localhost/api/discover/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  state.user = { id: "11111111-1111-4111-8111-111111111111" };
  process.env.API_URL = "http://api.test";
  resetRateLimits();
  vi.restoreAllMocks();
});

describe("discover search route", () => {
  it("requires a session", async () => {
    state.user = null;
    const spy = mockApi();
    expect((await search("piano")).status).toBe(401);
    expect(spy).not.toHaveBeenCalled();
  });

  it("rejects missing or tiny queries", async () => {
    const spy = mockApi();
    expect((await search(null)).status).toBe(400);
    expect((await search("a")).status).toBe(400);
    expect((await search("   ")).status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  it("forwards an encoded query with the user's token", async () => {
    const spy = mockApi(200, { results: [] });
    const res = await search("rock & roll/../x");
    expect(res.status).toBe(200);
    const [url, init] = spy.mock.calls[0] ?? [];
    expect(String(url)).toContain("/v1/discover/search?q=rock%20%26%20roll%2F..%2Fx");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer token-abc");
  });

  it("passes API errors through", async () => {
    mockApi(502, { error: { code: "discovery_unavailable", message: "Song search is not available right now" } });
    const res = await search("piano");
    expect(res.status).toBe(502);
    expect((await res.json()).error.code).toBe("discovery_unavailable");
  });
});

describe("discover import route", () => {
  it("requires a session", async () => {
    state.user = null;
    const spy = mockApi();
    expect((await importRequest({ identifier: "song-1", acknowledged: true })).status).toBe(401);
    expect(spy).not.toHaveBeenCalled();
  });

  it("validates the identifier before calling the API", async () => {
    const spy = mockApi();
    for (const identifier of ["", "../etc", "a/b", "-x", "x".repeat(101), 5]) {
      expect((await importRequest({ identifier, acknowledged: true })).status).toBe(400);
    }
    expect(spy).not.toHaveBeenCalled();
  });

  it("requires the license acknowledgement", async () => {
    const spy = mockApi();
    expect((await importRequest({ identifier: "song-1" })).status).toBe(400);
    expect((await importRequest({ identifier: "song-1", acknowledged: false })).status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  it("forwards only the allowed fields", async () => {
    const spy = mockApi(200, { song: { id: "s", title: "T" } });
    const res = await importRequest({ identifier: "song-1", filename: "a.mp3", url: "https://evil.test", acknowledged: true });
    expect(res.status).toBe(200);
    const [url, init] = spy.mock.calls[0] ?? [];
    expect(String(url)).toMatch(/\/v1\/discover\/import$/);
    expect(JSON.parse(String(init?.body))).toEqual({ identifier: "song-1", filename: "a.mp3", acknowledged: true });
  });

  it("limits how fast songs can be added", async () => {
    mockApi(200, { song: { id: "s", title: "T" } });
    let last = 200;
    for (let i = 0; i < 11; i += 1) last = (await importRequest({ identifier: "song-1", acknowledged: true })).status;
    expect(last).toBe(429);
  });
});

describe("discover assist route", () => {
  function ask(body: unknown) {
    return assistSongs(
      new Request("http://localhost/api/discover/assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
  }

  it("requires a session", async () => {
    state.user = null;
    const spy = mockApi();
    expect((await ask({ request: "party song" })).status).toBe(401);
    expect(spy).not.toHaveBeenCalled();
  });

  it("validates the request", async () => {
    const spy = mockApi();
    for (const request of ["", "a", " ", "x".repeat(301), 5]) {
      expect((await ask({ request })).status).toBe(400);
    }
    expect(spy).not.toHaveBeenCalled();
  });

  it("forwards only the request text", async () => {
    const spy = mockApi(200, { results: [], queries: [], assisted: false });
    const res = await ask({ request: " party song ", extra: "x" });
    expect(res.status).toBe(200);
    const [url, init] = spy.mock.calls[0] ?? [];
    expect(String(url)).toMatch(/\/v1\/discover\/assist$/);
    expect(JSON.parse(String(init?.body))).toEqual({ request: "party song" });
  });
});
