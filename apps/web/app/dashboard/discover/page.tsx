import { DiscoverFlow } from "@/components/dashboard/discover-flow";

export const metadata = { title: "Find free songs" };

export default function DiscoverPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Find free songs</h1>
        <p className="mt-1 text-muted">
          Search the Internet Archive for songs with an open Creative Commons or public domain license. Commercial
          music is not available here. Songs that forbid changes are left out, and the artist and license stay with
          each song so you can credit them.
        </p>
      </header>
      <p className="rounded-xl border border-line p-4 text-sm text-muted">
        Karaoki does not host or own these songs and does not verify who uploaded them or whether the license on
        the Internet Archive is correct. Licenses can change or be wrong. Always check the source page, follow the
        license terms, and keep the songs in your private library unless the license allows sharing. This is not
        legal advice. If you are the rights holder of a song listed here, use the{" "}
        <a href="/copyright" className="underline">
          takedown form
        </a>
        .
      </p>
      <DiscoverFlow />
    </div>
  );
}
