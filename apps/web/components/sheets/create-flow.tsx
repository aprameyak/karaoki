"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ExternalLink, Music, Search } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { DEFAULT_SETTINGS, SettingsFields, cleanSettings } from "@/components/sheets/settings-fields";
import { postJson, send } from "@/lib/http";

interface Work {
  id: string;
  title: string;
  composers: string[];
}

interface Rights {
  workId: string;
  title: string;
  composers: string[];
  allowed: boolean;
  reasons: string[];
  alternatives: { name: string; url: string }[];
}

export function CreateFlow() {
  const router = useRouter();
  const inflight = useRef(false);
  const [query, setQuery] = useState("");
  const [works, setWorks] = useState<Work[] | null>(null);
  const [rights, setRights] = useState<Rights | null>(null);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(label: string, task: () => Promise<void>) {
    if (inflight.current) return;
    inflight.current = true;
    setBusy(label);
    setError(null);
    try {
      await task();
    } finally {
      inflight.current = false;
      setBusy(null);
    }
  }

  function search(event: React.FormEvent) {
    event.preventDefault();
    const term = query.trim();
    if (term.length < 2) return;
    void run("search", async () => {
      const out = await send(`/api/sheets/search?q=${encodeURIComponent(term)}`);
      if (!out.ok || !out.res) return setError(out.message);
      setRights(null);
      setWorks(((await out.res.json()) as { works: Work[] }).works);
    });
  }

  function confirm(work: Work) {
    void run(work.id, async () => {
      const out = await send(`/api/sheets/rights/${work.id}`);
      if (!out.ok || !out.res) return setError(out.message);
      setRights((await out.res.json()) as Rights);
    });
  }

  function create() {
    if (!rights) return;
    void run("create", async () => {
      const out = await postJson("/api/sheets", { workId: rights.workId, settings: cleanSettings(settings) });
      if (!out.ok || !out.res) return setError(out.message);
      const body = (await out.res.json()) as { sheet: { id: string } };
      router.push(`/dashboard/sheets/${body.sheet.id}`);
    });
  }

  const step = !rights ? 0 : rights.allowed ? 2 : 1;

  return (
    <div className="space-y-5">
      <ol aria-label="Steps" className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {["Find the song", "Check the rights", "Choose how it looks"].map((label, i) => (
          <li key={label} aria-current={i === step ? "step" : undefined} className={i === step ? "font-semibold" : "text-muted"}>
            {i + 1}. {label}
          </li>
        ))}
      </ol>
      <form onSubmit={search} className="flex items-end gap-3">
        <div className="flex-1">
          <Label htmlFor="song">Song or piece title</Label>
          <Input id="song" placeholder="Greensleeves" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} maxLength={120} />
        </div>
        <Button type="submit" disabled={busy !== null || query.trim().length < 2}>
          <Search className="h-4 w-4" aria-hidden="true" />
          {busy === "search" ? "Searching..." : "Search"}
        </Button>
      </form>

      {error && <Alert>{error}</Alert>}

      <p role="status" className="sr-only">
        {works && !rights ? `${works.length} matching songs` : ""}
      </p>

      {works && !rights && (
        <ul aria-label="Matching songs" className="space-y-2">
          {works.length === 0 && <li className="text-sm text-muted">No songs matched. Try another title.</li>}
          {works.map((work) => (
            <li key={work.id} className="flex items-center justify-between gap-3 rounded-xl border border-line p-4">
              <div className="min-w-0">
                <p className="truncate font-medium">{work.title}</p>
                <p className="truncate text-sm text-muted">{work.composers.join(", ")}</p>
              </div>
              <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => confirm(work)}>
                {busy === work.id ? "Checking rights..." : "This one"}
              </Button>
            </li>
          ))}
        </ul>
      )}

      {rights && (
        <section className="space-y-4 rounded-xl border border-line p-5">
          <div>
            <h2 className="text-lg font-semibold">{rights.title}</h2>
            <p className="text-sm text-muted">{rights.composers.join(", ") || "Composer unknown"}</p>
          </div>
          {rights.allowed ? (
            <>
              <p className="text-sm text-muted">
                The composition is in the public domain by our check. An openly licensed recording will be found and
                written down for you. It usually takes a minute or two.
              </p>
              <SettingsFields value={settings} onChange={setSettings} />
              <Button onClick={create} disabled={busy !== null}>
                <Music className="h-4 w-4" aria-hidden="true" />
                {busy === "create" ? "Finding a recording..." : "Make sheet music"}
              </Button>
            </>
          ) : (
            <>
              <p className="text-sm">We cannot make sheet music for this one.</p>
              <ul className="list-disc pl-5 text-sm text-muted">
                {rights.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
              <p className="text-sm">You can get a licensed copy here:</p>
              <div className="flex flex-wrap gap-2">
                {rights.alternatives.map((shop) => (
                  <a
                    key={shop.name}
                    href={shop.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    {shop.name}
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  </a>
                ))}
              </div>
            </>
          )}
          <Button variant="ghost" size="sm" onClick={() => setRights(null)}>
            Back to results
          </Button>
        </section>
      )}
    </div>
  );
}
