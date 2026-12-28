import { notFound } from "next/navigation";
import { z } from "zod";
import { Studio, type Sheet } from "@/components/sheets/studio";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Sheet music" };

export default async function SheetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const supabase = await createClient();
  const { data } = await supabase.from("sheets").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  return (
    <div className="mx-auto max-w-4xl">
      <Studio initial={data as Sheet} />
    </div>
  );
}
