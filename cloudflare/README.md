# Karaoki practice studio

This standalone Cloudflare entry point keeps the original Next.js and Python app available. Guests can separate local audio and download two WAV files. Accounts sync playback speed only. Closing the tab discards the tracks. There is no server-side song library, recording or export queue in this version.

Use Node 24 and run these commands from this directory.

```sh
npm ci
npm test
npm run dev -- --port 8136
```

With Chrome installed, run `node tests/browser.mjs` in another terminal. The test downloads the pinned Demucs model from Hugging Face and processes a generated tone. It does not measure musical quality. The model is about 181 MB and the single-threaded WebAssembly runtime needs substantial memory. Check model redistribution and commercial usage terms before launch.

## Accounts

In Clerk, configure the production studio origin and sign-in methods. Use the publishable key and the PEM **public** JWT verification key from the same instance. No Clerk secret key is needed. For local sign-in, set both variables in an ignored .dev.vars file and initialize local D1 with `npx wrangler d1 execute karaoki-preferences --local --file schema.sql`.

The production D1 binding points at the existing preferences database. On a fresh account, create a database, update the binding and apply schema.sql remotely before enabling accounts.

```sh
npm run deploy
npx wrangler secret put CLERK_JWT_KEY
npx wrangler secret put CLERK_PUBLISHABLE_KEY
```

Paste each value at the prompt. The publishable key is served to browsers. Without both keys, only guest mode is available. Verify sign-in, save a speed, reload in a second browser, and confirm a different account starts at normal speed. Verify sign-out before launch. D1 stores the Clerk user ID and speed. Removing a Clerk account does not automatically delete this row.

Before inviting customers, test representative rights-cleared songs on target devices, including memory pressure and slow networks. Check that the studio makes no audio uploads and that both downloads play in a separate player.
