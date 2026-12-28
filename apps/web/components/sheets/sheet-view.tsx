"use client";

import { useEffect, useRef, useState } from "react";
import type { OpenSheetMusicDisplay } from "opensheetmusicdisplay";

export function SheetView({
  xml,
  onReady,
}: {
  xml: string;
  onReady: (display: OpenSheetMusicDisplay) => void;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const display = useRef<OpenSheetMusicDisplay | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stale = false;
    (async () => {
      const { OpenSheetMusicDisplay: Display } = await import("opensheetmusicdisplay");
      if (stale || !holder.current) return;
      const osmd = display.current ?? new Display(holder.current, { autoResize: true, backend: "svg", drawTitle: false, drawComposer: false, drawPartNames: false });
      display.current = osmd;
      onReady(osmd);
      await osmd.load(xml);
      if (stale) return;
      osmd.render();
      setFailed(false);
    })().catch(() => !stale && setFailed(true));
    return () => {
      stale = true;
    };
  }, [xml, onReady]);

  useEffect(() => {
    const layout = (width: string) => {
      if (!holder.current || !display.current?.IsReadyToRender()) return;
      const printing = width !== "";
      display.current.setOptions({ drawTitle: printing, drawComposer: printing });
      holder.current.style.width = width;
      display.current.render();
    };
    const before = () => layout("680px");
    const after = () => layout("");
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);

  return (
    <div id="sheet-print" className="overflow-x-auto rounded-xl bg-white p-4 text-black">
      {failed && <p role="alert">The notation could not be drawn. You can still download it below.</p>}
      <div ref={holder} data-testid="notation" />
    </div>
  );
}
