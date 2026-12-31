# Karaoki practice studio

This standalone Cloudflare entry point keeps the original Next.js and Python app available. Guests can separate audio, practice with timed lyrics, record and remix takes, and transcribe their own recordings. Accounts sync playback speed only. Closing the tab discards the tracks. Audio processing runs on the device.

The practice track is the synthetic mix from `apps/web/public/demo`. A folder selection lasts for the current tab session. Filtering runs locally. Opening the studio requests featured composer metadata from Internet Archive. Folder names and local searches stay on the device. Results link to the original item for rights review.

## Online recordings

The studio checks Wikimedia Commons for [Auld Lang Syne](https://commons.wikimedia.org/wiki/File:Auld_Lang_Syne_-_Nelly_Melba_(1905).ogg) and [Dreaming of Home and Mother](https://commons.wikimedia.org/wiki/File:Evan_Williams_Dreaming_of_Home_and_Mother_(1916).ogg). If neither is available, it tries the [Open Goldberg Variations](https://opengoldbergvariations.org/) on [Internet Archive](https://archive.org/details/cassetteur-open-goldberg-v1). The browser requests metadata first and retrieves audio only on selection. Source services receive the browser’s requests.

To add a track, review both the composition and recording rights, document the source and pin the SHA-256 of the reviewed file in `public/recordings.js`. Changed files and missing rights labels block import. General search results remain links. Run `node tests/recordings-browser.mjs` with the studio running to test playback and transcription against both sources.

## Local development

Use Node 24 and run these commands from this directory.

```sh
npm ci
npm test
npm run dev -- --port 8136
```

With Chrome installed, run `node tests/sheet-browser.mjs` to check Basic Pitch transcription, playback, editing and downloads. Run `node tests/browser.mjs` in another terminal. The test downloads the pinned Demucs model from Hugging Face and processes a generated tone. The recording test supplies a generated input stream. It does not measure musical quality or physical microphone latency. The model is about 181 MB and the single-threaded WebAssembly runtime needs substantial memory. Check model redistribution and commercial usage terms before launch.

## Sheet music

Basic Pitch runs in a separate worker. The score defaults to the strongest note at each onset on a 4/4 grid. With chords keeps up to four simultaneous pitches with a shared duration. The user supplies tempo. Transposing instruments use written pitches in MusicXML and concert pitch in MIDI. The preview plays a simple tone. Changing the tempo or rhythmic grid resets pitch edits. Print from the browser to save a PDF. These are draft melodies, not full arrangements.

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
