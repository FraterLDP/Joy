import { type ReaderComment, readReaderComments } from "@/data/readerCopy/readerCopy";
import type { MarginNote } from "@/data/types";
import { countWords } from "@/data/words";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { holdEditor, releaseEditor } from "@/state/editorBridge";
import { useProject } from "@/state/project";

export interface ReaderImport {
  readers: string[];
  added: number;
  /** Comments that were already in the book from an earlier copy of the file. */
  already: number;
  /** Their scene is gone. They are shown, so nothing a reader wrote is lost. */
  homeless: (ReaderComment & { reader: string })[];
  problems: string[];
}

function noteFrom(reader: string, comment: ReaderComment): MarginNote {
  const about = comment.asked ? `${comment.asked} ` : "";
  return {
    id: `reader-${comment.id}`,
    quote: comment.quote || comment.chapter || "This chapter",
    body: `${reader}: ${about}${comment.text}`,
    created: comment.created,
  };
}

/** Puts readers' comments in the margins, on the words they are about. The text is not touched. */
export async function importReaderComments(files: File[]): Promise<ReaderImport> {
  const result: ReaderImport = { readers: [], added: 0, already: 0, homeless: [], problems: [] };
  const opened = useProject.getState().opened;
  if (!opened) return result;
  const path = opened.path;
  const waiting = new Map<string, { reader: string; comment: ReaderComment }[]>();
  for (const file of files) {
    try {
      const read = readReaderComments(await file.text());
      result.readers.push(read.reader);
      for (const comment of read.comments) {
        const known = opened.nodes.some(
          (node) => node.id === comment.sceneId && node.kind === "scene",
        );
        if (!known) result.homeless.push({ ...comment, reader: read.reader });
        else {
          const list = waiting.get(comment.sceneId) ?? [];
          waiting.set(comment.sceneId, [...list, { reader: read.reader, comment }]);
        }
      }
    } catch (error) {
      result.problems.push(`${file.name}: ${errorMessage(error)}`);
    }
  }
  const client = await projectApi();
  for (const [sceneId, list] of waiting) {
    let replaced = false;
    try {
      await holdEditor(sceneId);
      const current = await client.readScene(path, sceneId);
      const have = new Set(current.notes.map((note) => note.id));
      const fresh = list
        .map(({ reader, comment }) => noteFrom(reader, comment))
        .filter((note) => {
          if (have.has(note.id)) return false;
          have.add(note.id);
          return true;
        });
      result.already += list.length - fresh.length;
      const node = useProject.getState().opened?.nodes.find((item) => item.id === sceneId);
      if (fresh.length === 0 || !node) continue;
      const words = countWords(current.body);
      const notes = [...current.notes, ...fresh];
      // Without the editor's own state, the page is read again and each quote is marked on it.
      await client.writeScene(path, sceneId, current.body, words, null, notes, node);
      useProject.getState().sceneChanged(await client.readScene(path, sceneId), words);
      replaced = true;
      result.added += fresh.length;
    } catch (error) {
      result.problems.push(errorMessage(error));
    } finally {
      if (!replaced) releaseEditor(sceneId);
    }
  }
  return result;
}
