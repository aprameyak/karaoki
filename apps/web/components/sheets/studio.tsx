"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Download, Play, Printer, Save, Square, Trash2, Undo2 } from "lucide-react";
import type { OpenSheetMusicDisplay } from "opensheetmusicdisplay";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { NoteEditor } from "@/components/sheets/note-editor";
import { DEFAULT_SETTINGS, SettingsFields, cleanSettings } from "@/components/sheets/settings-fields";
import { SheetView } from "@/components/sheets/sheet-view";
import { postJson, send } from "@/lib/http";
import { arrange, toMidi, toMusicXml, type RawNote, type Score, type SheetSettings } from "@/lib/sheet";
import { play } from "@/lib/sheet-player";

export interface Sheet {
  id: string;
  title: string;
  composers: string[];
  status: "queued" | "processing" | "completed" | "failed";
  stage: string | null;
  progress: number;
  error: string | null;
  notes: RawNote[] | null;
  tempo: number | string | null;
  settings: Partial<SheetSettings>;
  score: Score | null;
  source_url: string;
  source_license: string;
  source_creator: string | null;
}

const POLL_MS = 2000;
const STAGES: Record<string, string> = { downloading: "Getting the recording", transcribing: "Writing down the notes" };

export function Studio({ initial }: { initial: Sheet }) {
  const router = useRouter();
  const [sheet, setSheet] = useState(initial);
  const [settings, setSettings] = useState<SheetSettings>({ ...DEFAULT_SETTINGS, ...initial.settings });
  const [edited, setEdited] = useState<Score | null>(initial.score);
  const [history, setHistory] = useState<(Score | null)[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const display = useRef<OpenSheetMusicDisplay | null>(null);
  const stopper = useRef<(() => void) | null>(null);
  const ready = useCallback((osmd: OpenSheetMusicDisplay) => {
    display.current = osmd;
  }, []);
  const waiting = sheet.status === "queued" || sheet.status === "processing";

  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(async () => {
      const out = await send(`/api/sheets/${sheet.id}`, { cache: "no-store" });
      if (!out.ok || !out.res) return setError(out.message);
      setError(null);
      setSheet(((await out.res.json()) as { sheet: Sheet }).sheet);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, sheet.id]);

  useEffect(() => () => stopper.current?.(), []);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const sourceTempo = Number(sheet.tempo) || 100;
  const tempo = cleanSettings(settings).tempo ?? Math.round(sourceTempo);
  const { instrument, difficulty, arrangement, semitones } = settings;
  const score = useMemo(
    () =>
      edited ??
      arrange(sheet.notes ?? [], sourceTempo, { instrument, difficulty, arrangement, semitones, tempo: null }),
    [edited, sheet.notes, sourceTempo, instrument, difficulty, arrangement, semitones],
  );
  const composer = sheet.composers.join(", ");
  const xml = useMemo(
    () => toMusicXml(score, settings, sheet.title, composer),
    [score, settings, sheet.title, composer],
  );

  function stop() {
    stopper.current?.();
    stopper.current = null;
    display.current?.cursor?.hide();
    setPlaying(false);
  }

  function changeSettings(next: SheetSettings) {
    stop();
    const reshaped =
      next.instrument !== instrument ||
      next.difficulty !== difficulty ||
      next.arrangement !== arrangement ||
      next.semitones !== semitones;
    if (reshaped && edited) {
      if (!window.confirm("This arranges the music again and drops your note edits. Continue?")) return;
      setEdited(null);
      setHistory([]);
    }
    setSettings(next);
    setDirty(true);
    setMessage(null);
  }

  function start() {
    const cursor = display.current?.cursor;
    cursor?.reset();
    cursor?.show();
    setPlaying(true);
    stopper.current = play(score, tempo, (i) => i > 0 && cursor?.next(), stop);
  }

  function download(data: BlobPart, type: string, extension: string) {
    const url = URL.createObjectURL(new Blob([data], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${sheet.title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "sheet"}.${extension}`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function save() {
    setSaving(true);
    const out = await postJson(`/api/sheets/${sheet.id}`, { settings: cleanSettings(settings), score: edited });
    setSaving(false);
    setError(out.ok ? null : out.message);
    setMessage(out.ok ? "Saved" : null);
    if (out.ok) setDirty(false);
  }

  function undo() {
    stop();
    setEdited(history[history.length - 1] ?? null);
    setHistory(history.slice(0, -1));
    setDirty(true);
    setMessage(null);
  }

  async function remove() {
    if (!window.confirm("Delete this sheet?")) return;
    stop();
    const out = await postJson(`/api/sheets/${sheet.id}`, undefined, "DELETE");
    if (!out.ok) return setError(out.message);
    router.push("/dashboard/sheets");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <header>
        <Link href="/dashboard/sheets" className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-muted hover:text-ink">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All sheets
        </Link>
        <h1 className="text-3xl font-semibold tracking-tight">{sheet.title}</h1>
        <p className="mt-1 text-muted">{composer}</p>
        <p className="mt-1 text-sm text-muted">
          Transcribed from a{" "}
          <a href={sheet.source_url} target="_blank" rel="noreferrer noopener" className="underline">
            recording
          </a>
          {sheet.source_creator ? ` by ${sheet.source_creator}` : ""} ({sheet.source_license}).
        </p>
      </header>

      {error && <Alert>{error}</Alert>}

      {waiting && (
        <div role="status" className="space-y-2">
          <p className="text-sm">{STAGES[sheet.stage ?? ""] ?? "Waiting to start"}</p>
          <Progress value={sheet.progress} label="Transcription progress" />
        </div>
      )}

      {sheet.status === "failed" && (
        <>
          <Alert>{sheet.error ?? "Transcription failed"}</Alert>
          <Button variant="danger" size="sm" onClick={remove}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Delete
          </Button>
        </>
      )}

      {sheet.status === "completed" && (
        <>
          <p className="text-sm text-muted">
            This is an automatic transcription. Listen and check it, and fix any wrong notes below.
          </p>
          <SettingsFields value={settings} onChange={changeSettings} />
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={playing ? stop : start}>
              {playing ? <Square className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
              {playing ? "Stop" : "Play"}
            </Button>
            <Button variant="secondary" onClick={save} disabled={!dirty || saving}>
              <Save className="h-4 w-4" aria-hidden="true" />
              {saving ? "Saving..." : "Save"}
            </Button>
            <Button variant="ghost" onClick={undo} disabled={history.length === 0}>
              <Undo2 className="h-4 w-4" aria-hidden="true" />
              Undo
            </Button>
            <p role="status" className="text-sm text-muted">
              {dirty ? "Unsaved changes" : message}
            </p>
          </div>
          <div role="group" aria-label="Download" className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-sm text-muted">Download</span>
            <Button size="sm" variant="outline" onClick={() => window.print()}>
              <Printer className="h-4 w-4" aria-hidden="true" />
              PDF
            </Button>
            <Button size="sm" variant="outline" onClick={() => download(toMidi(score, settings, tempo), "audio/midi", "mid")}>
              <Download className="h-4 w-4" aria-hidden="true" />
              MIDI
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => download(xml, "application/vnd.recordare.musicxml+xml", "musicxml")}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              MusicXML
            </Button>
          </div>
          <SheetView xml={xml} onReady={ready} />
          <NoteEditor
            score={score}
            onChange={(next) => {
              stop();
              setHistory((past) => [...past.slice(-49), edited]);
              setEdited(next);
              setDirty(true);
              setMessage(null);
            }}
          />
          <div className="border-t border-line pt-4">
            <Button variant="danger" size="sm" onClick={remove}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Delete sheet
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
