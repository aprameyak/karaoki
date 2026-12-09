import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiscoverFlow } from "@/components/dashboard/discover-flow";

const result = {
  identifier: "free-song",
  title: "A Free Song",
  creator: "Ann Artist",
  license: { code: "by", label: "CC BY", url: "https://creativecommons.org/licenses/by/4.0/" },
  media: "audio",
  url: "https://archive.org/details/free-song",
  fits: true,
  format: "mp3",
  sizeBytes: 4 * 1024 * 1024,
  durationSeconds: 185,
};

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

function accept() {
  fireEvent.click(screen.getByRole("checkbox", { name: /I understand/ }));
}

async function search(term = "free") {
  fireEvent.change(screen.getByLabelText("Search free songs"), { target: { value: term } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /^Search$/ }));
  });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("DiscoverFlow", () => {
  it("does not search for fewer than two characters", () => {
    render(<DiscoverFlow />);
    fireEvent.change(screen.getByLabelText("Search free songs"), { target: { value: "a" } });
    expect((screen.getByRole("button", { name: /^Search$/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lists results with the artist, license and source", async () => {
    fetchMock.mockResolvedValueOnce(reply({ results: [result] }));
    render(<DiscoverFlow />);
    await search("free song");
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("/api/discover/search?q=free%20song");
    expect(screen.getByText("A Free Song")).toBeTruthy();
    expect(screen.getByText(/Ann Artist/)).toBeTruthy();
    const license = screen.getByRole("link", { name: "CC BY" }) as HTMLAnchorElement;
    expect(license.href).toBe("https://creativecommons.org/licenses/by/4.0/");
    expect(license.rel).toContain("noopener");
  });

  it("shows length and size, and blocks songs that do not fit the plan", async () => {
    fetchMock.mockResolvedValueOnce(
      reply({
        results: [
          result,
          { ...result, identifier: "big", title: "Too Big", fits: false, reason: "no_suitable_file" },
        ],
      }),
    );
    render(<DiscoverFlow />);
    await search();
    expect(screen.getByText(/3:05/)).toBeTruthy();
    expect(screen.getByText(/Too large or too long/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Add Too Big to your library" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("says when a song was already in the library", async () => {
    fetchMock
      .mockResolvedValueOnce(reply({ results: [result] }))
      .mockResolvedValueOnce(reply({ song: { id: "song-uuid", title: "A Free Song" }, alreadyAdded: true }));
    render(<DiscoverFlow />);
    await search();
    accept();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add A Free Song to your library" }));
    });
    expect(screen.getByText(/already in your library/)).toBeTruthy();
  });

  it("keeps Add disabled until the license is acknowledged", async () => {
    fetchMock.mockResolvedValueOnce(reply({ results: [result] }));
    render(<DiscoverFlow />);
    await search();
    const add = screen.getByRole("button", { name: "Add A Free Song to your library" }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    accept();
    expect(add.disabled).toBe(false);
    expect(screen.getByText(/Credit the creator/)).toBeTruthy();
  });

  it("says when nothing was found", async () => {
    fetchMock.mockResolvedValueOnce(reply({ results: [] }));
    render(<DiscoverFlow />);
    await search();
    expect(screen.getByText(/Nothing found/)).toBeTruthy();
  });

  it("shows search errors", async () => {
    fetchMock.mockResolvedValueOnce(
      reply({ error: { code: "discovery_unavailable", message: "Song search is not available right now" } }, 502),
    );
    render(<DiscoverFlow />);
    await search();
    expect(screen.getByRole("alert").textContent).toContain("not available right now");
  });

  it("adds a song and links to it", async () => {
    fetchMock
      .mockResolvedValueOnce(reply({ results: [result] }))
      .mockResolvedValueOnce(reply({ song: { id: "song-uuid", title: "A Free Song" } }))
      .mockResolvedValueOnce(reply({ job: { id: "job" } }));
    render(<DiscoverFlow />);
    await search();
    accept();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add A Free Song to your library" }));
    });
    const [url, init] = fetchMock.mock.calls[1] ?? [];
    expect(url).toBe("/api/discover/import");
    expect(JSON.parse(init?.body)).toEqual({ identifier: "free-song", acknowledged: true });
    const link = screen.getByRole("link", { name: "Open song" }) as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("/dashboard/songs/song-uuid");
    expect(fetchMock.mock.calls[2]?.[0]).toBe("/api/songs/song-uuid/process");
    expect(screen.getByText(/Making the karaoke version now/)).toBeTruthy();
  });

  it("can add a song without starting processing", async () => {
    fetchMock
      .mockResolvedValueOnce(reply({ results: [result] }))
      .mockResolvedValueOnce(reply({ song: { id: "song-uuid", title: "A Free Song" } }));
    render(<DiscoverFlow />);
    await search();
    accept();
    fireEvent.click(screen.getByRole("checkbox", { name: /Start making the karaoke version/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add A Free Song to your library" }));
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/Making the karaoke version now/)).toBeNull();
  });

  it("keeps the song when processing cannot start", async () => {
    fetchMock
      .mockResolvedValueOnce(reply({ results: [result] }))
      .mockResolvedValueOnce(reply({ song: { id: "song-uuid", title: "A Free Song" } }))
      .mockResolvedValueOnce(reply({ error: { code: "quota_exceeded", message: "You have used all of your songs." } }, 402));
    render(<DiscoverFlow />);
    await search();
    accept();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add A Free Song to your library" }));
    });
    expect(screen.getByText(/was added to your library/)).toBeTruthy();
    expect(screen.getByText(/could not be started:/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open song" })).toBeTruthy();
  });

  it("asks the assistant and shows its reasons", async () => {
    fetchMock.mockResolvedValueOnce(
      reply({
        results: [{ ...result, why: "Clear lead vocal", picked: true }],
        queries: ["upbeat pop", "dance"],
        assisted: true,
      }),
    );
    render(<DiscoverFlow />);
    fireEvent.change(screen.getByLabelText("Or describe what you want to sing"), { target: { value: "party song" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("/api/discover/assist");
    expect(JSON.parse(init?.body)).toEqual({ request: "party song" });
    expect(screen.getByText("Clear lead vocal")).toBeTruthy();
    expect(screen.getByText(/searched for: upbeat pop, dance/)).toBeTruthy();
    expect(screen.getByText(/Nothing is added until you choose it/)).toBeTruthy();
  });

  it("says when the assistant is not set up", async () => {
    fetchMock.mockResolvedValueOnce(reply({ results: [result], queries: ["party"], assisted: false }));
    render(<DiscoverFlow />);
    fireEvent.change(screen.getByLabelText("Or describe what you want to sing"), { target: { value: "party" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    });
    expect(screen.getByText(/not set up here/)).toBeTruthy();
    expect(screen.getByText("A Free Song")).toBeTruthy();
  });

  it("shows why an import failed and lets the user try again", async () => {
    fetchMock
      .mockResolvedValueOnce(reply({ results: [result] }))
      .mockResolvedValueOnce(
        reply({ error: { code: "license_not_allowed", message: "Only open licenses can be added" } }, 403),
      );
    render(<DiscoverFlow />);
    await search();
    accept();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add A Free Song to your library" }));
    });
    expect(screen.getByRole("alert").textContent).toContain("Only open licenses");
    expect((screen.getByRole("button", { name: "Add A Free Song to your library" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });
});
