import Link from "next/link";
import { CreateFlow } from "@/components/sheets/create-flow";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Sheet music" };

const STATUS: Record<string, string> = { queued: "Waiting", processing: "Writing notes", failed: "Could not finish" };

export default async function SheetsPage() {
  const supabase = await createClient();
  const { data: sheets } = await supabase
    .from("sheets")
    .select("id, title, status, created_at")
    .order("created_at", { ascending: false })
    .limit(50);

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Sheet Music Studio</h1>
        <p className="mt-1 text-muted">
          Turn a public domain piece into sheet music from an openly licensed recording. You get up to 5 sheets a
          month.
        </p>
      </header>
      <CreateFlow />
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Your sheets</h2>
        {sheets?.length ? (
          <ul className="space-y-2">
            {sheets.map((sheet) => (
              <li key={sheet.id}>
                <Link
                  href={`/dashboard/sheets/${sheet.id}`}
                  className="flex justify-between gap-3 rounded-xl border border-line p-4 hover:bg-surface-2"
                >
                  <span className="truncate">{sheet.title}</span>
                  <span className="shrink-0 text-sm text-muted">
                    {sheet.status === "completed" ? new Date(sheet.created_at).toLocaleDateString() : (STATUS[sheet.status] ?? sheet.status)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Sheets you make are listed here. Search above to make the first one.</p>
        )}
      </section>
    </div>
  );
}
