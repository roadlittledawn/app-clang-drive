// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StorageSummary } from "./storage-summary";

const api = vi.hoisted(() => ({ storage: {} as unknown }));
vi.mock("@/lib/api/graphql", async (orig) => ({ ...(await orig<object>()), gql: vi.fn(async () => ({ storage: api.storage })) }));

const renderIt = (storage: unknown) => {
  api.storage = storage;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <StorageSummary />
    </QueryClientProvider>,
  );
};
afterEach(cleanup);

const drives = [
  { id: "p", name: "My Files", kind: "PERSONAL", bytesUsed: 1536 },
  { id: "d", name: "Family", kind: "SHARED", bytesUsed: 3 * 1024 ** 3 },
];

describe("StorageSummary (R39)", () => {
  it("shows the total and each drive", async () => {
    renderIt({ total: 1536 + 3 * 1024 ** 3, allDrives: null, database: null, drives });
    const section = await screen.findByRole("region", { name: "Storage" });
    expect(section.textContent).toContain("3.0 GB used");
    expect(section.textContent).toContain("My Files1.5 KB");
    expect(section.textContent).toContain("Family3.0 GB");
    expect(screen.queryByText("All drives")).toBeNull();
  });

  it("adds every drive and the database for admins", async () => {
    renderIt({ total: 10, allDrives: 5 * 1024 ** 3, database: 40 * 1024 ** 2, drives });
    expect((await screen.findByText("All drives")).nextElementSibling!.textContent).toBe("5.0 GB");
    expect(screen.getByText("Database").nextElementSibling!.textContent).toBe("40 MB of 512 MB");
  });
});
