import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreateFlow } from "@/components/sheets/create-flow";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const work = { id: "w1", title: "Ode to Joy", composers: ["Ludwig van Beethoven"] };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetcher = vi.fn();

async function choose(allowed: boolean) {
  fetcher.mockResolvedValueOnce(reply({ works: [work] }));
  fetcher.mockResolvedValueOnce(
    reply({
      workId: "w1",
      ...work,
      allowed,
      reasons: allowed ? [] : ["Still protected"],
      alternatives: [{ name: "Musicnotes", url: "https://www.musicnotes.com/search/go?w=ode" }],
    }),
  );
  render(<CreateFlow />);
  fireEvent.change(screen.getByLabelText("Song or piece title"), { target: { value: "ode" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Search" })));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "This one" })));
}

describe("CreateFlow", () => {
  beforeEach(() => vi.stubGlobal("fetch", fetcher));
  afterEach(() => {
    vi.unstubAllGlobals();
    fetcher.mockReset();
  });

  it("makes a sheet for a permitted piece", async () => {
    await choose(true);
    fetcher.mockResolvedValueOnce(reply({ sheet: { id: "s1" } }, 202));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Make sheet music" })));
    expect(JSON.parse(fetcher.mock.calls[2]![1].body).workId).toBe("w1");
    expect(push).toHaveBeenCalledWith("/dashboard/sheets/s1");
  });

  it("offers licensed copies for a protected piece", async () => {
    await choose(false);
    expect(screen.getByText("Still protected")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Musicnotes/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Make sheet music" })).toBeNull();
  });
});
