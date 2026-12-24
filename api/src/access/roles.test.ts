import { describe, expect, it } from "vitest";
import { ACTIONS, can, effectiveRole, type Action, type DriveAccess, type Role } from "./roles.js";

/**
 * The full role × action matrix, written out by hand from the table in docs/architecture.md (not derived from the
 * code under test), so any change to who-can-do-what shows up here.
 */
const ALLOWED: Record<Role, Action[]> = {
  owner: [
    "list", "preview", "download", "zip",
    "createFolder", "upload", "rename", "move", "editMetadata", "trash", "restore",
    "share", "createLink", "revokeLink", "deleteForever", "emptyTrash",
  ],
  manager: [
    "list", "preview", "download", "zip",
    "createFolder", "upload", "rename", "move", "editMetadata", "trash", "restore",
    "share", "createLink", "revokeLink", "deleteForever", "emptyTrash",
    "manageMembers", "renameDrive", "deleteDrive",
  ],
  editor: [
    "list", "preview", "download", "zip",
    "createFolder", "upload", "rename", "move", "editMetadata", "trash", "restore",
  ],
  viewer: ["list", "preview", "download", "zip"],
  none: [],
};

describe("can: every role × every action", () => {
  const cases = (Object.keys(ALLOWED) as Role[]).flatMap((role) =>
    ACTIONS.map((action) => ({ role, action, expected: ALLOWED[role].includes(action) })),
  );

  it("covers all 5 roles × all actions", () => {
    expect(cases).toHaveLength(5 * ACTIONS.length);
  });

  it.each(cases)("$role → $action: $expected", ({ role, action, expected }) => {
    expect(can(role, action)).toBe(expected);
  });
});

describe("effectiveRole", () => {
  const personal: DriveAccess = { kind: "personal", ownerId: "alice" };
  const family: DriveAccess = {
    kind: "shared",
    members: [
      { userId: "mgr", role: "manager" },
      { userId: "ed", role: "editor" },
      { userId: "view", role: "viewer" },
    ],
  };
  // drive root → "Photos" (f1) → "1990s" (f2) → item i1
  const item = { _id: "i1", ancestors: [{ _id: "f1" }, { _id: "f2" }] };

  it("gives a personal drive's owner owner, and nobody else anything", () => {
    expect(effectiveRole({ userId: "alice", drive: personal, item })).toBe("owner");
    expect(effectiveRole({ userId: "bob", drive: personal, item })).toBe("none");
  });

  it("uses the member's role on a shared drive", () => {
    expect(effectiveRole({ userId: "mgr", drive: family })).toBe("manager");
    expect(effectiveRole({ userId: "ed", drive: family })).toBe("editor");
    expect(effectiveRole({ userId: "view", drive: family })).toBe("viewer");
    expect(effectiveRole({ userId: "stranger", drive: family })).toBe("none");
  });

  it("grants a share on the item itself", () => {
    const shares = [{ itemId: "i1", granteeUserId: "bob", role: "viewer" as const }];
    expect(effectiveRole({ userId: "bob", drive: personal, item, shares })).toBe("viewer");
  });

  it("grants a share on any ancestor folder (it covers the whole subtree)", () => {
    const shares = [{ itemId: "f1", granteeUserId: "bob", role: "editor" as const }];
    expect(effectiveRole({ userId: "bob", drive: personal, item, shares })).toBe("editor");
  });

  it("ignores shares on unrelated items and shares for other people", () => {
    const shares = [
      { itemId: "other", granteeUserId: "bob", role: "editor" as const },
      { itemId: "f1", granteeUserId: "carol", role: "editor" as const },
    ];
    expect(effectiveRole({ userId: "bob", drive: personal, item, shares })).toBe("none");
  });

  it("takes the highest of several shares", () => {
    const shares = [
      { itemId: "f1", granteeUserId: "bob", role: "viewer" as const },
      { itemId: "f2", granteeUserId: "bob", role: "editor" as const },
    ];
    expect(effectiveRole({ userId: "bob", drive: personal, item, shares })).toBe("editor");
  });

  it("takes the higher of drive role and share role", () => {
    const upgrade = [{ itemId: "f2", granteeUserId: "view", role: "editor" as const }];
    expect(effectiveRole({ userId: "view", drive: family, item, shares: upgrade })).toBe("editor");
    const noDowngrade = [{ itemId: "f2", granteeUserId: "mgr", role: "viewer" as const }];
    expect(effectiveRole({ userId: "mgr", drive: family, item, shares: noDowngrade })).toBe("manager");
  });

  it("compares ObjectId-like ids by value", () => {
    const oid = (hex: string) => ({ toString: () => hex });
    const shares = [{ itemId: oid("abc"), granteeUserId: "bob", role: "viewer" as const }];
    const placed = { _id: oid("i9"), ancestors: [{ _id: oid("abc") }] };
    expect(effectiveRole({ userId: "bob", drive: personal, item: placed, shares })).toBe("viewer");
  });
});
