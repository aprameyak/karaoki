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
      <DiscoverFlow />
    </div>
  );
}
