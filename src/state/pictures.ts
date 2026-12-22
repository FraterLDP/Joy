import type { Editor } from "@tiptap/core";
import {
  isOwnPicture,
  pictureMime,
  picturesIn,
  readPicture,
  type Picture,
  type Pictures,
} from "@/data/pictures";
import { PictureNode } from "@/data/pictureNode";
import type { BookExport } from "@/data/types";
import { decodeBase64, encodeBase64 } from "@/lib/base64";
import { errorMessage } from "@/lib/message";
import { projectApi, type ProjectApi } from "@/persistence/api";
import { useProject } from "@/state/project";

const LONGEST = 3600;

async function readOwn(client: ProjectApi, path: string, src: string): Promise<Picture | null> {
  if (!isOwnPicture(src)) return null;
  const stored = await client.readAsset(path, src.slice("assets/".length));
  return stored ? readPicture(decodeBase64(stored)) : null;
}

export function pictureAddress(picture: Picture): string {
  return `data:${pictureMime(picture)};base64,${encodeBase64(picture.bytes)}`;
}

/** Every picture these texts use. One that is missing is left out. */
export async function loadPictures(path: string, texts: string[]): Promise<Pictures> {
  const client = await projectApi();
  const found: Pictures = {};
  for (const src of new Set(texts.flatMap(picturesIn))) {
    const picture = await readOwn(client, path, src);
    if (picture) found[src] = picture;
  }
  return found;
}

/** A book with its pictures, ready to export. */
export async function readWholeBook(path: string, bookId: string): Promise<BookExport> {
  const book = await (await projectApi()).readBook(path, bookId);
  const texts = book.chapters.flatMap((chapter) => chapter.scenes.map((scene) => scene.body));
  return { ...book, pictures: await loadPictures(path, texts) };
}

/**
 * A PNG or JPEG every store and printer takes. A photo from a phone is drawn again, which
 * turns it the right way up and leaves out where it was taken.
 */
async function prepare(file: File): Promise<{ bytes: Uint8Array; name: string }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const picture = readPicture(bytes);
  const plain =
    picture &&
    picture.type !== "gif" &&
    Math.max(picture.width, picture.height) <= LONGEST &&
    !(picture.type === "jpg" && hasExif(bytes));
  const stem = file.name.replace(/\.[^.]*$/, "") || "picture";
  if (plain) return { bytes, name: `${stem}.${picture.type}` };
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("Joy could not read that picture. Use a PNG, JPEG, WebP, or GIF file.");
  });
  const scale = Math.min(1, LONGEST / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const kind = picture?.type === "jpg" ? "jpg" : "png";
  const drawn = await new Promise<Blob | null>((done) =>
    canvas.toBlob(done, kind === "jpg" ? "image/jpeg" : "image/png", 0.93),
  );
  if (!drawn) throw new Error("Joy could not read that picture.");
  return { bytes: new Uint8Array(await drawn.arrayBuffer()), name: `${stem}.${kind}` };
}

/** Keeps a picture with the project, and gives back the address its text uses. */
export async function storePicture(client: ProjectApi, path: string, file: File): Promise<string> {
  const ready = await prepare(file);
  return `assets/${await client.writeAsset(path, ready.name, encodeBase64(ready.bytes))}`;
}

function hasExif(bytes: Uint8Array): boolean {
  const head = String.fromCharCode(...bytes.subarray(0, 4096));
  return head.includes("Exif");
}

const pictureFiles = (files: Iterable<File>) =>
  [...files].filter((file) => file.type.startsWith("image/"));

async function addPictures(editor: Editor, files: File[], at?: number) {
  const path = useProject.getState().opened?.path;
  if (!path) return;
  for (const file of files) {
    try {
      const src = await storePicture(await projectApi(), path, file);
      if (editor.isDestroyed) return;
      const node = { type: "picture", attrs: { src, alt: "", title: "" } };
      const { selection, doc } = editor.state;
      const paragraph = { type: "paragraph", content: [node] };
      const spot = at === undefined ? selection.$to : doc.resolve(Math.min(at, doc.content.size));
      // An empty line becomes the picture. Otherwise it goes on a line of its own below.
      if (spot.depth > 0 && spot.parent.content.size === 0) {
        editor.chain().insertContentAt(spot.pos, node).run();
      } else {
        const below = spot.depth > 0 ? spot.after(1) : spot.pos;
        editor.chain().insertContentAt(below, paragraph).run();
      }
    } catch (error) {
      useProject.setState({ error: errorMessage(error) });
    }
  }
}

/** Pictures for a writing page: shown from the project, and added by paste or drop. */
export const Pictured = PictureNode.extend({
  onCreate() {
    showing.add(this.editor);
  },
  onDestroy() {
    showing.delete(this.editor);
  },
}).configure({
  show: async (src) => {
    const path = useProject.getState().opened?.path;
    const picture = path ? await readOwn(await projectApi(), path, src) : null;
    return picture ? pictureAddress(picture) : null;
  },
});

const showing = new Set<Editor>();
const newest = () => [...showing].at(-1);

/** Takes a paste or a drop that is a picture. Words that came with one are pasted as words. */
export function takePictures(data: DataTransfer | null, at?: number): boolean {
  const editor = newest();
  const files = pictureFiles(data?.files ?? []);
  if (!editor || files.length === 0 || data?.getData("text/plain").trim()) return false;
  void addPictures(editor, files, at);
  return true;
}

export function choosePictures() {
  const editor = newest();
  if (!editor) return;
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/png,image/jpeg,image/webp,image/gif";
  input.multiple = true;
  input.onchange = () => void addPictures(editor, pictureFiles(input.files ?? []));
  input.click();
}
