function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return ~crc >>> 0;
}

function u16(view: DataView, offset: number, value: number) {
  view.setUint16(offset, value, true);
}

function u32(view: DataView, offset: number, value: number) {
  view.setUint32(offset, value, true);
}

/** A stored (uncompressed) zip, used when the desktop shell is not running. */
export function zipStored(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const crc = crc32(file.data);
    const local = new DataView(new ArrayBuffer(30));
    u32(local, 0, 0x04034b50);
    u16(local, 4, 20);
    u32(local, 14, crc);
    u32(local, 18, file.data.length);
    u32(local, 22, file.data.length);
    u16(local, 26, name.length);
    const localBytes = new Uint8Array(local.buffer);
    locals.push(localBytes, name, file.data);
    const central = new DataView(new ArrayBuffer(46));
    u32(central, 0, 0x02014b50);
    u16(central, 4, 20);
    u16(central, 6, 20);
    u32(central, 16, crc);
    u32(central, 20, file.data.length);
    u32(central, 24, file.data.length);
    u16(central, 28, name.length);
    u32(central, 42, offset);
    centrals.push(new Uint8Array(central.buffer), name);
    offset += localBytes.length + name.length + file.data.length;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  u32(end, 0, 0x06054b50);
  u16(end, 8, files.length);
  u16(end, 10, files.length);
  u32(end, 12, centralSize);
  u32(end, 16, offset);
  const chunks = [...locals, ...centrals, new Uint8Array(end.buffer)];
  const out = new Uint8Array(chunks.reduce((sum, part) => sum + part.length, 0));
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}
