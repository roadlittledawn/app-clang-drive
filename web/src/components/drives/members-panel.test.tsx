// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MembersPanel } from "./members-panel";
import { NewDriveForm } from "./new-drive-form";
import { expectAccessible } from "@/test/axe";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push, replace: vi.fn() }) }));
const api = vi.hoisted(() => ({ handlers: {} as Record<string, (vars: Record<string, unknown>) => unknown> }));
vi.mock("@/lib/api/graphql", async (orig) => {
  const real = await orig<typeof import("@/lib/api/graphql")>();
  return {
    ...real,
    gql: vi.fn(async (doc: unknown, vars: Record<string, unknown>) => {
      const name = /(?:query|mutation) (\w+)/.exec(String(doc))![1]!;
      const handler = api.handlers[name];
      if (!handler) throw new Error(`no handler for ${name}`);
      return handler(vars);
    }),
  };
});
const { ApiError } = await import("@/lib/api/graphql");

const person = (id: string, name: string) => ({ id, name, email: `${id}@example.com` });
const member = (id: string, name: string, role: string) => ({ person: person(id, name), role, addedAt: "2026-12-01T00:00:00.000Z" });

function drive(overrides: Record<string, unknown> = {}) {
  return {
    id: "d1",
    kind: "SHARED",
    name: "Family",
    myRole: "MANAGER",
    members: [member("me", "Clinton", "MANAGER"), member("mom", "Mom", "EDITOR")],
    pendingMembers: [] as { email: string; role: string; addedAt: string }[],
    ...overrides,
  };
}

function setup(d = drive()) {
  api.handlers = {
    Me: () => ({ me: { id: "me", email: "me@example.com", name: "Clinton", isAdmin: false } }),
    Drives: () => ({ drives: [{ id: "p1", kind: "PERSONAL", name: "My Files", myRole: "OWNER", members: [] }] }),
    DriveDetails: () => ({ drive: d }),
    Users: () => ({ users: [person("me", "Clinton"), person("dad", "Dad"), person("dana", "Dana")] }),
    SetMember: () => ({ setMember: d }),
  };
  const onClose = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MembersPanel driveId="d1" onClose={onClose} />
    </QueryClientProvider>,
  );
  return { onClose, setMember: vi.spyOn(api.handlers, "SetMember") };
}

const row = (name: RegExp) => screen.getByText(name).closest("li")!;

describe("MembersPanel: the last-manager rule (R10)", () => {
  beforeEach(() => nav.push.mockReset());
  afterEach(cleanup);

  it("tells the only manager why they can't leave or demote themselves, and disables those controls", async () => {
    setup();
    expect(await screen.findByText(/You're the only manager\. Make someone else a manager before you leave/)).toBeTruthy();
    const mine = row(/\(you\)/);
    expect((within(mine).getByLabelText(/Role for Clinton/) as HTMLSelectElement).disabled).toBe(true);
    expect((within(mine).getByRole("button", { name: "Leave drive" }) as HTMLButtonElement).disabled).toBe(true);
    // Other members' roles stay editable.
    expect((screen.getByLabelText("Role for Mom") as HTMLSelectElement).disabled).toBe(false);
  });

  it("shows the server's last-manager message on the row when a change is refused", async () => {
    const { setMember } = setup(drive({ members: [member("me", "Clinton", "MANAGER"), member("mom", "Mom", "MANAGER")] }));
    setMember.mockImplementation(() => {
      throw new ApiError("A shared drive needs at least one manager. Make someone else a manager first, then try again.", "CONFLICT", "LAST_MANAGER");
    });
    await screen.findByLabelText("Role for Mom");
    expect(screen.queryByText(/You're the only manager/)).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText("Role for Mom"), "VIEWER");
    const alert = await within(row(/^Mom$/)).findByRole("alert");
    expect(alert.textContent).toMatch(/needs at least one manager/);
  });
});

describe("MembersPanel", () => {
  beforeEach(() => nav.push.mockReset());
  afterEach(cleanup);

  it("shows members read-only to non-managers, with no add form or invites", async () => {
    setup(drive({ myRole: "VIEWER", members: [member("mom", "Mom", "MANAGER"), member("me", "Clinton", "VIEWER")] }));
    expect(await screen.findByText("2 members")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Name or email" })).toBeNull();
    expect(screen.queryByLabelText(/Role for/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Rename drive" })).toBeNull();
    expect(screen.getByRole("button", { name: "Leave drive" })).toBeTruthy();
    await expectAccessible();
  });

  it("adds someone by email with the chosen role", async () => {
    const { setMember } = setup();
    const input = await screen.findByRole("combobox", { name: "Name or email" });
    await userEvent.type(input, "grandma@example.com");
    await userEvent.selectOptions(screen.getByLabelText("Role"), "VIEWER");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(setMember).toHaveBeenCalledWith({ driveId: "d1", user: { email: "grandma@example.com" }, role: "VIEWER" });
  });

  it("picks a person from the list with the keyboard, skipping current members", async () => {
    const { setMember } = setup();
    const input = await screen.findByRole("combobox", { name: "Name or email" });
    await userEvent.type(input, "d");
    const options = within(await screen.findByRole("listbox", { name: "People" })).getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["DDaddad@example.com", "DDanadana@example.com"]);
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect((input as HTMLInputElement).value).toBe("Dana");
    await userEvent.keyboard("{Enter}");
    expect(setMember).toHaveBeenCalledWith({ driveId: "d1", user: { userId: "dana" }, role: "EDITOR" });
  });

  it("asks for a person or an email instead of sending free text", async () => {
    const { setMember } = setup();
    await userEvent.type(await screen.findByRole("combobox", { name: "Name or email" }), "grandma");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/enter an email address/);
    expect(setMember).not.toHaveBeenCalled();
  });

  it("lists pending invites and cancels one", async () => {
    const { setMember } = setup(drive({ pendingMembers: [{ email: "grandma@example.com", role: "VIEWER", addedAt: "2026-12-01T00:00:00.000Z" }] }));
    expect(await screen.findByText("grandma@example.com")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Cancel invite" }));
    expect(setMember).toHaveBeenCalledWith({ driveId: "d1", user: { email: "grandma@example.com" }, role: null });
  });

  it("confirms before leaving, then goes to My Files", async () => {
    const { setMember } = setup(drive({ myRole: "EDITOR", members: [member("mom", "Mom", "MANAGER"), member("me", "Clinton", "EDITOR")] }));
    setMember.mockImplementation(() => ({ setMember: { ...drive(), myRole: "NONE" } }));
    await userEvent.click(await screen.findByRole("button", { name: "Leave drive" }));
    expect(screen.getByText(/You'll lose access to its files/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Leave drive" }));
    expect(setMember).toHaveBeenCalledWith({ driveId: "d1", user: { userId: "me" }, role: null });
    await vi.waitFor(() => expect(nav.push).toHaveBeenCalledWith("/drive/p1"));
  });

  it("deletes the drive after confirming, then opens the Trash (R9)", async () => {
    setup();
    const remove = vi.fn(() => ({ deleteDrive: true }));
    api.handlers.DeleteDrive = remove;
    api.handlers.DeletedDrives = () => ({ deletedDrives: [] });
    await userEvent.click(await screen.findByRole("button", { name: "Delete drive" }));
    const confirm = screen.getByRole("group", { name: "Delete Family" });
    expect(confirm.textContent).toContain("waits in the Trash for 30 days");
    expect(remove).not.toHaveBeenCalled();
    await userEvent.click(within(confirm).getByRole("button", { name: "Delete drive" }));
    expect(remove).toHaveBeenCalledWith({ id: "d1" });
    await vi.waitFor(() => expect(nav.push).toHaveBeenCalledWith("/trash"));
  });

  it("offers Delete drive only to managers", async () => {
    setup(drive({ myRole: "EDITOR" }));
    await screen.findByText("2 members");
    expect(screen.queryByRole("button", { name: "Delete drive" })).toBeNull();
  });

  it("closes on Escape", async () => {
    const { onClose } = setup();
    await screen.findByText("2 members");
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });
});

describe("NewDriveForm", () => {
  beforeEach(() => nav.push.mockReset());
  afterEach(cleanup);

  it("creates the drive and opens it with the members panel", async () => {
    api.handlers = { CreateSharedDrive: (v) => ({ createSharedDrive: { ...drive(), id: "new", name: v.name } }) };
    const onDone = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NewDriveForm onDone={onDone} />
      </QueryClientProvider>,
    );
    await userEvent.type(screen.getByLabelText("Name the shared drive"), "Family{Enter}");
    await vi.waitFor(() => expect(nav.push).toHaveBeenCalledWith("/drive/new?panel=members"));
    expect(onDone).toHaveBeenCalled();
  });
});
