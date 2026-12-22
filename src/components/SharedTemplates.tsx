import { useRef, useState } from "react";
import { emptyBookCompile, normalizeCompile } from "@/data/compile";
import { defaultBookId } from "@/data/importTarget";
import {
  newTemplates,
  readTemplateFile,
  templateSummary,
  type TemplateFile,
} from "@/data/templateFile";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";
import { useWorld } from "@/state/world";

/** Hands a project's own beat sheets, entry types and page design to another writer. */
export function SharedTemplates() {
  const opened = useProject((state) => state.opened);
  const activeId = useProject((state) => state.scene?.id ?? null);
  const [note, setNote] = useState("");
  const [found, setFound] = useState<TemplateFile | null>(null);
  const [withLook, setWithLook] = useState(false);
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  if (!opened) return null;
  const { path, nodes, manifest } = opened;
  const bookId = defaultBookId(nodes, activeId);
  const bookTitle = nodes.find((node) => node.id === bookId)?.title ?? "";

  async function run(work: () => Promise<string>) {
    setBusy(true);
    try {
      setNote(await work());
    } catch (error) {
      setNote(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const share = () =>
    run(async () => {
      const api = await projectApi();
      const book = bookId ? (await api.loadCompile(path)).books[bookId] : undefined;
      const file: TemplateFile = {
        joyTemplates: 1,
        beatSheets: await api.loadPlotTemplates(path),
        entryTypes: (await api.loadWorld(path)).templates,
        ...(book?.design
          ? {
              look: {
                design: book.design,
                bodyFont: book.bodyFont,
                headingFont: book.headingFont,
              },
            }
          : {}),
      };
      const holds = templateSummary(file);
      if (!holds) {
        return "There is nothing to share yet. Make a beat sheet in Plot, an entry type in World, or a page design first.";
      }
      const dest = await api.pickSave(`${manifest.name} templates.json`);
      if (!dest) return "";
      await api.writeExportFile(dest, new TextEncoder().encode(JSON.stringify(file, null, 2)));
      return `Saved ${holds}. None of your writing is in the file.`;
    });

  const read = (file: File) =>
    run(async () => {
      setFound(null);
      const next = readTemplateFile(await file.text(), () => crypto.randomUUID());
      if (!templateSummary(next)) return "That file has no templates in it.";
      setWithLook(false);
      setFound(next);
      return "";
    });

  const add = (file: TemplateFile) =>
    run(async () => {
      const api = await projectApi();
      const [sheets, world] = await Promise.all([api.loadPlotTemplates(path), api.loadWorld(path)]);
      const fresh = newTemplates(file, sheets, world.templates);
      if (fresh.beatSheets.length) {
        await api.writePlotTemplates(path, [...sheets, ...fresh.beatSheets]);
      }
      if (fresh.entryTypes.length) {
        await api.writeTemplates(path, [...world.templates, ...fresh.entryTypes]);
        await useWorld.getState().load(path);
      }
      const look = withLook && bookId ? file.look : undefined;
      if (look && bookId) {
        const compile = await api.loadCompile(path);
        const book = { ...(compile.books[bookId] ?? emptyBookCompile()), ...look };
        await api.writeCompile(
          path,
          normalizeCompile({ books: { ...compile.books, [bookId]: book } }),
        );
      }
      setFound(null);
      const added = templateSummary({ ...fresh, look });
      return added ? `Added ${added}.` : "This project already has all of them.";
    });

  return (
    <section>
      <h2>Templates</h2>
      <p className="quiet">
        Give your beat sheets, World entry types and page design to another project or another
        writer. The file never holds your writing.
      </p>
      <div className="actions">
        <button className="ghost" type="button" disabled={busy} onClick={() => void share()}>
          Save my templates
        </button>
        <button
          className="ghost"
          type="button"
          disabled={busy}
          onClick={() => picker.current?.click()}
        >
          Open a template file
        </button>
        <input
          ref={picker}
          type="file"
          hidden
          accept=".json"
          aria-label="Choose a template file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void read(file);
          }}
        />
      </div>
      {found ? (
        <div className="stack">
          <p>
            <strong>This file has {templateSummary(found)}.</strong>
          </p>
          <ul>
            {[...found.beatSheets, ...found.entryTypes].map((item) => (
              <li key={item.id}>{item.name}</li>
            ))}
          </ul>
          {found.look && bookId ? (
            <label className="publish-check">
              <input
                type="checkbox"
                checked={withLook}
                onChange={(event) => setWithLook(event.target.checked)}
              />
              Use its page design for {bookTitle}, in place of the one there now
            </label>
          ) : null}
          <div className="actions">
            <button
              className="primary"
              type="button"
              disabled={busy || (!withLook && !found.beatSheets.length && !found.entryTypes.length)}
              onClick={() => void add(found)}
            >
              Add to this project
            </button>
            <button className="ghost" type="button" onClick={() => setFound(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      <p role="status">{note}</p>
    </section>
  );
}
