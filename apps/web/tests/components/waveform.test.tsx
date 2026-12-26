import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Waveform } from "@/components/player/waveform";

describe("Waveform", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function setup(progress: number) {
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      disconnect() {}
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const onSeek = vi.fn();
    render(<Waveform peaks={[0.2, 0.8]} progress={progress} duration={200} onSeek={onSeek} />);
    const slider = screen.getByRole("slider");
    slider.setPointerCapture = vi.fn();
    slider.getBoundingClientRect = () => ({ left: 100, width: 400 }) as DOMRect;
    return { slider, onSeek };
  }

  it("reports playback position to assistive tech", () => {
    const { slider } = setup(0.25);
    expect(slider.getAttribute("aria-valuemax")).toBe("200");
    expect(slider.getAttribute("aria-valuenow")).toBe("50");
  });

  it("seeks to the clamped pointer position", () => {
    const { slider, onSeek } = setup(0);
    for (const clientX of [200, 0, 900]) {
      fireEvent(slider, new MouseEvent("pointerdown", { bubbles: true, clientX }));
    }
    expect(onSeek.mock.calls.map(([ratio]) => ratio)).toEqual([0.25, 0, 1]);
  });
});
