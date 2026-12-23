# Architecture

## Pieces

| Piece | Tech | Job |
| --- | --- | --- |
| Web | Next.js 16, React 19, Tailwind 4 | Pages, auth screens, dashboard, player. Server routes talk to Supabase and the API |
| API | FastAPI | Checks uploads, enforces plan limits, reserves quota, queues jobs, account export and deletion |
| Worker | RQ, Demucs, FFmpeg | Separates vocals, encodes MP3s, uploads results |
| Database | Postgres (Supabase) | All data, row level security, quota functions |
| Storage | Supabase Storage | Private buckets: `originals`, `stems`, `recordings` |
| Queue | Redis | Three queues (`separation`, `adjust`, `mix`) and rate limiting |

## Who is allowed to do what

The browser only ever holds the user's session. Requests that need more than the user's own rights go through the API, which holds the service role key.

- The web app creates a song row and signed upload URL as the user. Row level security makes sure it's their own row and their own folder.
- The API verifies the user's token with Supabase before doing anything, then uses a direct database connection.
- Only the service role can call `reserve_processing_job` and `finish_processing_job`. Users can't call them.

## Database

Tables: `plans`, `profiles`, `user_preferences`, `songs`, `audio_files`, `processing_jobs`, `recordings`, `audio_exports`, `lyrics`, `usage_records`, `audit_events`, `copyright_reports`, `support_requests`.

Things worth knowing:

- There is a single `free` row in `plans`. It holds the monthly job, storage, file size and duration limits, so you can change the limits with one update.
- `profiles.plan_id` and `is_admin` can't be changed by the user (column level grants).
- A partial unique index allows only one queued or processing job per song, which stops double submits.
- `reserve_processing_job` locks the user's monthly usage row, checks the plan limit, creates the job and increments usage in one transaction.
- `finish_processing_job` closes the job and gives the quota back if it failed or was canceled. Calling it twice does nothing.
- `usage_records` is keyed by month, so quotas reset by themselves.

## Job life cycle

`queued` -> `processing` -> `completed` | `failed` | `canceled`

The worker reports a stage (downloading, validating, preparing, separating, encoding, uploading) and a percentage. The separation percentage comes straight from Demucs's own progress output. Nothing is faked.

A job that gets stuck (for example the worker is killed) is failed and refunded by the cleanup process after 30 minutes without progress.

## Stem separation

The API puts song jobs on the Redis `separation` queue. The RQ worker listens
to that queue and also handles key and tempo exports from `adjust` and recording
mixes from `mix`. Encoding is a stage of a separation job on the same worker.

1. The worker downloads the original from private storage. It uses FFprobe to
   validate the format and duration. Song uploads accept MP3, WAV, M4A and FLAC.
2. FFmpeg converts the audio to stereo, 44.1 kHz, 16-bit PCM WAV for Demucs.
3. Demucs runs with `--two-stems vocals` and writes `vocals.wav` and
   `no_vocals.wav`. The worker reads progress from Demucs during this stage.
4. FFmpeg encodes both stems as 192 kbps MP3s. The worker uploads them as
   `vocals.mp3` and `instrumental.mp3` to the private `stems` bucket.

### Local worker settings

Follow the [local setup instructions](../README.md#running-it-with-docker-compose) to fill
in the root `.env`, then start the stack with `docker compose up --build`.
Compose starts Redis and sets `REDIS_URL` for the API and worker. The worker
image includes FFmpeg, Demucs and the default `htdemucs` model.

| Variable | Read by | Purpose |
| --- | --- | --- |
| `DEMUCS_MODEL` | API | Model to store on new jobs. Defaults to `htdemucs`. |
| `DEMUCS_DEVICE` | Worker | Optional device selection. Leave it blank for Demucs to choose, set `cpu` to force CPU execution, or use `cuda` with a CUDA-enabled worker image. |
| `OMP_NUM_THREADS` | Worker | CPU thread limit passed to Demucs. Defaults to `4`. |

## Exports and recordings

- A key and tempo export is a row in `audio_exports`. The API queues it on the `adjust` queue and the worker renders it with FFmpeg's Rubber Band filter, so pitch and tempo are independent. Previews are the first 30 seconds and are removed after 24 hours.
- A recording starts in the browser (MediaRecorder). The browser uploads it to the private `recordings` bucket with a signed URL. The API validates the file with ffprobe and queues a mix on the `mix` queue. The worker lines it up with the instrumental using the sync offset, applies the volumes and writes an MP3. A mix can be re-done with different settings.
- Neither feature uses a monthly song credit. They are limited by rate limits, the number of running exports, and storage.

## Admin

The admin pages call the API with the signed-in user's token. The API checks `profiles.is_admin` on every request. There is no way to set that flag from the app. Set it with SQL (see the deployment notes). Admins see jobs, reports and support requests, never audio files.

## Email

When a job finishes or fails, the worker sends one email through Resend if `RESEND_API_KEY` and `EMAIL_FROM` are set and the user has not turned notifications off. Failures to send are logged and never affect the job.

## Deleting things

Users cannot delete songs or takes through the database. The web app calls the API, which removes every file for the song (original, stems, exports, mixes) from all three buckets and only then deletes the rows. If storage fails, nothing is deleted and the user can try again. Admins can remove a reported song the same way.

## Quota rules

- A job takes one of the monthly slots when it is queued.
- The slot is returned if the job fails, or is canceled before a worker picked it up.
- Canceling a running job keeps the slot, so cancel-and-retry cannot be used to get free compute.
- Exports, previews and recordings do not use song slots. They are limited by rate limits, the number of running exports, previews per hour, takes per song and storage. Those limits are checked with a lock on the user's profile row so parallel requests can't slip past them.

## Cleanup

`python -m worker.cleanup --loop` runs every 15 minutes and:

- fails jobs that stopped making progress (30 minutes while processing, 6 hours while queued), and exports and mixes that did the same,
- removes storage objects nobody registered after a day,
- removes leftover temp folders from killed workers,
- removes uploads that never finished after 24 hours,
- removes preview exports after 24 hours,
- deletes audit events older than a year.

## Not built yet

Automatic lyric timing from speech recognition.
