import { describe, expect, it } from "vitest";
import { collectFiles, fromFolderPicker, isJunk, takeEntries } from "./drop-overlay";

const file = (name: string, webkitRelativePath = "") => Object.assign(new File(["x"], name), { webkitRelativePath }) as File;
const fileEntry = (name: string) => ({ isFile: true, isDirectory: false, name, file: (ok: (f: File) => void) => ok(file(name)) });
/** A folder whose reader hands out its children in batches of `batch`, like Chrome (100). */
const dirEntry = (name: string, children: object[], batch = 100) => ({
  isFile: false,
  isDirectory: true,
  name,
  createReader: () => {
    let at = 0;
    return {
      readEntries: (ok: (e: object[]) => void) => {
        ok(children.slice(at, at + batch));
        at += batch;
      },
    };
  },
});
const names = (files: Awaited<ReturnType<typeof collectFiles>>["files"]) =>
  files.map((f) => ("file" in f ? `${f.relativePath}/${f.file.name}` : f.name));

describe("collectFiles", () => {
  it("walks nested folders, reading every batch, and keeps each file's folders", async () => {
    const many = Array.from({ length: 250 }, (_, i) => fileEntry(`p${i}.jpg`));
    const tree = dirEntry("Trip", [fileEntry("a.jpg"), dirEntry("Day 1", many, 100), dirEntry("Empty", [])]);
    const { files, unreadable } = await collectFiles([tree as never, fileEntry("loose.txt") as never]);
    expect(unreadable).toEqual([]);
    expect(files).toHaveLength(252);
    expect(names(files).slice(0, 3)).toEqual(["Trip/a.jpg", "Trip/Day 1/p0.jpg", "Trip/Day 1/p1.jpg"]);
    expect(names(files).at(-1)).toBe("loose.txt");
  });

  it("keeps folders with nothing to upload, the deepest only", async () => {
    const tree = dirEntry("Trip", [
      fileEntry("a.jpg"),
      dirEntry("Empty", []),
      dirEntry("Only junk", [fileEntry(".DS_Store")]),
      dirEntry("Outer", [dirEntry("Inner", [])]),
      dirEntry("Full", [fileEntry("b.jpg"), dirEntry("Nested empty", [])]),
    ]);
    const { files, emptyFolders } = await collectFiles([tree as never, dirEntry("Blank", []) as never]);
    expect(names(files)).toEqual(["Trip/a.jpg", "Trip/Full/b.jpg"]);
    expect(emptyFolders).toEqual(["Trip/Empty", "Trip/Only junk", "Trip/Outer/Inner", "Trip/Full/Nested empty", "Blank"]);
  });

  it("skips system junk and reports what can't be read", async () => {
    const locked = { isFile: false, isDirectory: true, name: "Locked", createReader: () => ({ readEntries: (_ok: unknown, fail: (e: unknown) => void) => fail(new Error("denied")) }) };
    const tree = dirEntry("Trip", [fileEntry(".DS_Store"), fileEntry("._a.jpg"), fileEntry("Thumbs.db"), fileEntry("a.jpg"), locked]);
    const { files, unreadable } = await collectFiles([tree as never]);
    expect(names(files)).toEqual(["Trip/a.jpg"]);
    expect(unreadable).toEqual(["Trip/Locked"]);
  });

  it("takes plain files when the browser gives no entries", async () => {
    const data = { items: [], files: [file("a.txt"), file(".DS_Store")] } as unknown as DataTransfer;
    const { files } = await collectFiles(takeEntries(data));
    expect(names(files)).toEqual(["a.txt"]);
  });
});

describe("fromFolderPicker", () => {
  it("turns each file's path into its folders", () => {
    const picked = fromFolderPicker([file("a.jpg", "Trip/a.jpg"), file("b.jpg", "Trip/Day 1/b.jpg"), file(".DS_Store", "Trip/.DS_Store")]);
    expect(names(picked)).toEqual(["Trip/a.jpg", "Trip/Day 1/b.jpg"]);
  });
});

it("knows junk when it sees it", () => {
  expect(isJunk(".DS_Store")).toBe(true);
  expect(isJunk("desktop.ini")).toBe(true);
  expect(isJunk("._IMG_1.jpg")).toBe(true);
  expect(isJunk(".env")).toBe(false);
});
