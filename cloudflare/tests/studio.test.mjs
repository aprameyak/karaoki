import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker from "../worker.mjs";
import { wav } from "../wav.mjs";

test("exports interleaved stereo without clipping", async () => {
  const file = wav([2, 0], [-2, 1]);
  const view = new DataView(await file.arrayBuffer());
  assert.equal(view.getUint32(24, true), 44100);
  assert.equal(view.getUint32(40, true), 8);
  assert.equal(view.getInt16(44, true), 32767);
  assert.equal(view.getInt16(46, true), -32767);
  assert.throws(() => wav([NaN], [1]));
});

const origin = "https://studio.example.org";
const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const encode = (data) =>
  Buffer.from(JSON.stringify(data)).toString("base64url");
function token(sub, azp = origin) {
  const now = Math.floor(Date.now() / 1000);
  const header = encode({
    alg: "RS256",
    cat: "cl_B7d4PD111AAA",
    typ: "JWT",
    kid: "local",
  });
  const claims = encode({
    sub,
    azp,
    sid: "session",
    iss: "https://clerk.example.org",
    iat: now,
    nbf: now,
    exp: now + 60,
  });
  const input = header + "." + claims;
  return (
    input +
    "." +
    sign("sha256", Buffer.from(input), privateKey).toString("base64url")
  );
}

test("only a valid session can save and read its own speed", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const env = {
    CLERK_PUBLISHABLE_KEY: "test",
    CLERK_JWT_KEY: publicKey.export({ type: "spki", format: "pem" }),
    LIMIT: { limit: () => ({ success: true }) },
    DB: {
      prepare: (sql) => ({
        bind: (...args) => ({
          first: () => db.prepare(sql).get(...args),
          run: () => db.prepare(sql).run(...args),
        }),
      }),
    },
  };
  function call(jwt, body) {
    const headers = new Headers();
    if (jwt) headers.set("Authorization", "Bearer " + jwt);
    if (body) headers.set("Content-Length", String(body.length));
    return worker.fetch(
      new Request(origin + "/api/speed", {
        method: body ? "PUT" : "GET",
        headers,
        body,
      }),
      env,
    );
  }
  assert.equal((await call()).status, 401);
  assert.equal((await call("invalid")).status, 401);
  assert.equal(
    (await call(token("alice", "https://other.example.org"))).status,
    401,
  );
  assert.equal((await call(token("alice"), "4")).status, 400);
  assert.equal((await call(token("alice"), "0.75")).status, 204);
  assert.deepEqual(await (await call(token("alice"))).json(), { speed: 0.75 });
  assert.deepEqual(await (await call(token("bob"))).json(), { speed: 1 });
  env.LIMIT.limit = () => ({ success: false });
  assert.equal((await call(token("alice"))).status, 429);
  db.close();
});
