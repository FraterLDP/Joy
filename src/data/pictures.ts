/** A picture kept in the project's assets folder, ready to go into an exported file. */
export interface Picture {
  bytes: Uint8Array;
  type: "png" | "jpg" | "gif";
  width: number;
  height: number;
}

/** Keyed by the address in the Markdown, such as `assets/harbor-1a2b.png`. */
export type Pictures = Record<string, Picture>;

const OWN = /^assets\/[\w-][\w.-]*$/;
const IN_TEXT = /!\[[^\]\n]*\]\((assets\/[\w.-]+)(?:\s+"[^"\n]*")?\)/g;

/** Joy shows only pictures from the project. An address on the web is never fetched. */
export function isOwnPicture(src: string): boolean {
  return OWN.test(src);
}

export function picturesIn(text: string): string[] {
  return [...new Set([...text.matchAll(IN_TEXT)].map((match) => match[1]!))].filter(isOwnPicture);
}

export function withoutPictures(text: string): string {
  return text.replace(IN_TEXT, " ");
}

/** Reads the kind and size from the file itself, whatever its name says. */
export function readPicture(bytes: Uint8Array): Picture | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length > 24 && view.getUint32(0) === 0x89504e47) {
    return { bytes, type: "png", width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (bytes.length > 10 && view.getUint32(0) === 0x47494638) {
    return { bytes, type: "gif", width: view.getUint16(6, true), height: view.getUint16(8, true) };
  }
  if (bytes.length < 4 || view.getUint16(0) !== 0xffd8) return null;
  let at = 2;
  while (at + 9 < bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    const frame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (frame) {
      return { bytes, type: "jpg", width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
    }
    at += 2 + view.getUint16(at + 2);
  }
  return null;
}

const DOTS_PER_INCH = 150;

/** How large a picture is printed, in inches: never wider or taller than the room for it. */
export function printedSize(
  picture: Pick<Picture, "width" | "height">,
  roomWidth: number,
  roomHeight: number,
): { width: number; height: number } {
  const wide = Math.max(1, picture.width) / DOTS_PER_INCH;
  const high = Math.max(1, picture.height) / DOTS_PER_INCH;
  const scale = Math.min(1, roomWidth / wide, roomHeight / high);
  return { width: wide * scale, height: high * scale };
}

const MIME = { png: "image/png", jpg: "image/jpeg", gif: "image/gif" } as const;

export function pictureMime(picture: Picture): string {
  return MIME[picture.type];
}
