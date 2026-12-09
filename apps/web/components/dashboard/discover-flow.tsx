"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { ExternalLink, Plus, Search } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { postJson, send } from "@/lib/http";
import { licenseNotice } from "@/lib/licenses";
import { formatBytes, formatDuration } from "@/lib/utils";

export interface DiscoverResult {
  identifier: string;
  title: string;
  creator: string | null;
  license: { code: string; label: string; url: string };
  media: string;
  url: string;
  fits: boolean;
  reason?: string;
  format?: string;
  sizeBytes?: number | null;
  durationSeconds?: number | null;
}

interface Imported {
  songId: string;
  title: string;
  already: boolean;
}

const REASONS: Record<string, string> = {
  no_suitable_file: "Too large or too long for your plan",
};

function details(result: DiscoverResult): string {
  if (!result.fits) return REASONS[result.reason ?? ""] ?? "Not available for your plan";
  const parts: string[] = [];
  if (result.durationSeconds) parts.push(formatDuration(result.durationSeconds));
  if (result.sizeBytes) parts.push(formatBytes(result.sizeBytes));
  if (result.format) parts.push(result.format.toUpperCase());
  return parts.join(" · ");
}

export function DiscoverFlow() {
  const inflight = useRef(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<DiscoverResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [imported, setImported] = useState<Imported | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function search(event: React.FormEvent) {
    event.preventDefault();
    const term = query.trim();
    if (term.length < 2 || inflight.current) return;
    inflight.current = true;
    setSearching(true);
    setError(null);
    setImported(null);
    try {
      const out = await send(`/api/discover/search?q=${encodeURIComponent(term)}`);
      if (!out.ok || !out.res) {
        setError(out.message);
        return;
      }
      const body = (await out.res.json()) as { results: DiscoverResult[] };
      setResults(body.results);
    } finally {
      inflight.current = false;
      setSearching(false);
    }
  }

  async function add(result: DiscoverResult) {
    if (inflight.current) return;
    inflight.current = true;
    setAdding(result.identifier);
    setError(null);
    setImported(null);
    try {
      const out = await postJson("/api/discover/import", { identifier: result.identifier, acknowledged });
      if (!out.ok || !out.res) {
        setError(out.message);
        return;
      }
      const body = (await out.res.json()) as {
        song: { id: string; title: string };
        alreadyAdded?: boolean;
      };
      setImported({ songId: body.song.id, title: body.song.title, already: body.alreadyAdded === true });
    } finally {
      inflight.current = false;
      setAdding(null);
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={search} className="space-y-3">
        <Label htmlFor="discover-query">Search free songs</Label>
        <div className="flex gap-3">
          <Input
            id="discover-query"
            value={query}
            maxLength={120}
            placeholder="Song or artist"
            onChange={(event) => setQuery(event.target.value)}
          />
          <Button type="submit" disabled={searching || query.trim().length < 2}>
            <Search className="h-4 w-4" aria-hidden="true" />
            {searching ? "Searching" : "Search"}
          </Button>
        </div>
      </form>

      {error ? <Alert>{error}</Alert> : null}

      {imported ? (
        <Alert tone="success">
          <p>{imported.already ? `${imported.title} is already in your library.` : `${imported.title} was added to your library.`}</p>
          <Link href={`/dashboard/songs/${imported.songId}`} className={buttonVariants({ className: "mt-3" })}>
            Open song
          </Link>
        </Alert>
      ) : null}

      {results && results.length === 0 ? (
        <p className="text-muted">Nothing found. Try the artist&apos;s name or fewer words.</p>
      ) : null}

      {results && results.length > 0 ? (
        <label className="flex items-start gap-3 rounded-xl border border-line p-4 text-sm">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(event) => setAcknowledged(event.target.checked)}
            className="mt-1 h-4 w-4"
          />
          <span>
            I understand that each song stays under its own license, that the license comes from the person who
            uploaded it and has not been checked by Karaoki, and that I am responsible for following it, including
            crediting the creator and not sharing or selling songs where the license does not allow it.
          </span>
        </label>
      ) : null}

      {results && results.length > 0 ? (
        <ul className="divide-y divide-line rounded-2xl border border-line">
          {results.map((result) => (
            <li key={result.identifier} className="flex flex-wrap items-center justify-between gap-4 p-4">
              <div className="min-w-0">
                <p className="truncate font-medium">{result.title}</p>
                <p className="text-sm text-muted">
                  {result.creator ?? "Unknown artist"}
                  {" · "}
                  <a href={result.license.url} target="_blank" rel="noopener noreferrer" className="underline">
                    {result.license.label}
                  </a>
                  {" · "}
                  <a
                    href={result.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 underline"
                  >
                    Source <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </p>
                <p className="text-sm text-muted">{details(result)}</p>
                <p className="text-xs text-muted">{licenseNotice(result.license.label)}</p>
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={adding !== null || !result.fits || !acknowledged}
                aria-label={`Add ${result.title} to your library`}
                onClick={() => add(result)}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {adding === result.identifier ? "Adding" : "Add"}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
