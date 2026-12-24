import { beforeEach, describe, expect, it, vi } from "vitest";
import { encodeBase64 } from "@/lib/base64";
import { projectApi } from "@/persistence/api";
import { registerPending } from "./editorBridge";
import { useLibrary } from "./library";
import { useLibraryDrive } from "./libraryDrive";
import { useProject } from "./project";

const files = new Map<string, { name: string; changed: string; text: string }>();
let chosen: string[] | null = [];

const drive = () => useLibraryDrive.getState();
const docs = () => useLibrary.getState().docs;
const doc = (title: string) => {
  const found = docs().find((item) => item.title === title);
  if (!found) throw new Error(`no ${title}`);
  return found;
};

beforeEach(async () => {
  vi.restoreAllMocks();
  files.clear();
  drive().clear();
  const api = await projectApi();
  vi.spyOn(api, "drivePick").mockImplementation(async () =>
    chosen ? { account: "you@example.com", files: chosen } : null,
  );
  vi.spyOn(api, "driveRead").mockImplementation(async (id) => {
    const file = files.get(id);
    if (!file) return null;
    const base64 = encodeBase64(new TextEncoder().encode(file.text));
    return { fileName: file.name, changed: file.changed, base64 };
  });
  vi.spyOn(api, "driveChanges").mockImplementation(async (ids) =>
    Object.fromEntries(
      ids.flatMap((id) => {
        const file = files.get(id);
        return file ? [[id, file.changed]] : [];
      }),
    ),
  );
  vi.spyOn(api, "driveStatus").mockResolvedValue({
    available: true,
    connected: true,
    on: false,
    synced: "",
    encrypted: false,
    locked: false,
    moving: false,
  });
  await useProject.getState().createProject(`Library ${crypto.randomUUID()}`);
  await useLibrary.getState().load(useProject.getState().opened!.path);
  files.set("a", { name: "Tides.md", changed: "1", text: "High at noon." });
  files.set("b", { name: "Lamps.txt", changed: "1", text: "Oil only." });
  chosen = ["a", "b"];
});

describe("the Library and Google Drive", () => {
  it("adds the chosen files once", async () => {
    await drive().add();
    expect(drive().notice).toBe("Added 2 documents from Google Drive.");
    expect(doc("Tides")).toMatchObject({ body: "High at noon.", edited: false });
    await drive().add();
    expect(docs()).toHaveLength(2);
    expect(drive().notice).toBe("2 files were in the Library already.");
    chosen = null;
    await drive().add();
    expect(drive().notice).toBe("No files were chosen.");
  });

  it("adds the rest when one file cannot be read", async () => {
    files.set("c", { name: "Cat.png", changed: "1", text: "" });
    chosen = ["c", "a"];
    await drive().add();
    expect(docs().map((item) => item.title)).toEqual(["Tides"]);
    expect(drive().error).toContain("Choose a .md");
  });

  it("brings in changes from Drive, and leaves a document that was changed here too", async () => {
    await drive().add();
    await useLibrary.getState().update(doc("Lamps").id, { body: "Oil and candles." });
    files.set("a", { name: "Tides.md", changed: "2", text: "High at one." });
    files.set("b", { name: "Lamps.txt", changed: "2", text: "Gas." });
    await drive().check();
    expect(doc("Tides").body).toBe("High at one.");
    expect(doc("Lamps").body).toBe("Oil and candles.");
    expect(drive().changed).toEqual({ [doc("Lamps").id]: "2" });

    await drive().keepMine(doc("Lamps"));
    await drive().check();
    expect(drive().changed).toEqual({});
    expect(doc("Lamps")).toMatchObject({ body: "Oil and candles.", edited: true });

    files.set("b", { name: "Lamps.txt", changed: "3", text: "Electric." });
    await drive().check();
    await drive().takeDrive(doc("Lamps"));
    expect(doc("Lamps")).toMatchObject({ body: "Electric.", edited: false });
    expect(doc("Lamps (my changes)")).toMatchObject({ body: "Oil and candles.", drive: null });
    expect(useLibrary.getState().selectedId).toBe(doc("Lamps").id);
  });

  it("does not write over words that are typed but not saved", async () => {
    await drive().add();
    const { id } = doc("Tides");
    registerPending(() => useLibrary.getState().update(id, { body: "My own note." }));
    files.set("a", { name: "Tides.md", changed: "2", text: "High at one." });
    await drive().check();
    expect(doc("Tides").body).toBe("My own note.");
    expect(drive().changed).toEqual({ [id]: "2" });
  });

  it("keeps a document whose file is gone, and adds nothing after the writer stops waiting", async () => {
    await drive().add();
    files.delete("a");
    await drive().check();
    expect(drive().gone).toEqual([doc("Tides").id]);
    expect(doc("Tides").body).toBe("High at noon.");

    let answer: (value: { account: string; files: string[] }) => void = () => undefined;
    vi.spyOn(await projectApi(), "drivePick").mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    files.set("c", { name: "Late.md", changed: "1", text: "Late." });
    const adding = drive().add();
    drive().stopWaiting();
    answer({ account: "you@example.com", files: ["c"] });
    await adding;
    expect(docs()).toHaveLength(2);
    expect(drive().busy).toBe("");
  });
});
