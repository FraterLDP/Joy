import type { IndexDocument, IndexDump, IndexNote, IndexSnapshot, SearchHit } from "./types";

export type SqlValue = string | number | null;

export interface Sql {
  exec(sql: string): void | Promise<void>;
  run(sql: string, params?: SqlValue[]): void | Promise<void>;
  all<T>(sql: string, params?: SqlValue[]): T[] | Promise<T[]>;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    parent_id TEXT,
    path TEXT NOT NULL,
    order_index INTEGER NOT NULL,
    word_count INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE VIRTUAL TABLE IF NOT EXISTS documents_fts USING fts5(
    id UNINDEXED,
    title,
    body,
    tokenize = 'unicode61'
  )`,
  `CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY,
    scene_id TEXT NOT NULL,
    quote TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS snapshots (
    id TEXT PRIMARY KEY,
    scene_id TEXT NOT NULL,
    label TEXT NOT NULL,
    path TEXT NOT NULL,
    word_count INTEGER NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS links (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL,
    target_id TEXT,
    target_name TEXT,
    kind TEXT NOT NULL
  )`,
];

export async function ensureSchema(db: Sql): Promise<void> {
  for (const statement of SCHEMA) await db.exec(statement);
  await db.run(`INSERT INTO meta (key, value) VALUES ('schema', '1') ON CONFLICT(key) DO NOTHING`);
}

export async function rebuildIndex(db: Sql, dump: IndexDump): Promise<void> {
  await ensureSchema(db);
  await db.exec("DELETE FROM documents");
  await db.exec("DELETE FROM documents_fts");
  await db.exec("DELETE FROM notes");
  await db.exec("DELETE FROM snapshots");
  for (const document of dump.documents) await upsertDocument(db, document, false);
  for (const note of dump.notes) await insertNote(db, note);
  for (const snapshot of dump.snapshots) await insertSnapshot(db, snapshot);
}

export async function upsertDocument(
  db: Sql,
  document: IndexDocument,
  ensure = true,
): Promise<void> {
  if (ensure) await ensureSchema(db);
  await db.run(`DELETE FROM documents WHERE id = ?`, [document.id]);
  await db.run(`DELETE FROM documents_fts WHERE id = ?`, [document.id]);
  await db.run(
    `INSERT INTO documents (id, kind, title, parent_id, path, order_index, word_count, updated_at, body)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      document.id,
      document.kind,
      document.title,
      document.parentId,
      document.path,
      document.orderIndex,
      document.wordCount,
      document.updatedAt,
      document.body,
    ],
  );
  await db.run(`INSERT INTO documents_fts (id, title, body) VALUES (?, ?, ?)`, [
    document.id,
    document.title,
    document.body,
  ]);
}

export async function deleteDocument(db: Sql, id: string): Promise<void> {
  await ensureSchema(db);
  await db.run(`DELETE FROM documents WHERE id = ?`, [id]);
  await db.run(`DELETE FROM documents_fts WHERE id = ?`, [id]);
}

export async function replaceSceneNotes(
  db: Sql,
  sceneId: string,
  notes: IndexNote[],
): Promise<void> {
  await ensureSchema(db);
  await db.run(`DELETE FROM notes WHERE scene_id = ?`, [sceneId]);
  for (const note of notes) await insertNote(db, note);
}

export function toFtsQuery(input: string): string | null {
  const tokens = input.match(/[\p{L}\p{N}]+/gu);
  if (!tokens || tokens.length === 0) return null;
  return tokens.map((token) => `"${token}"*`).join(" AND ");
}

export async function searchIndex(db: Sql, input: string): Promise<SearchHit[]> {
  const query = toFtsQuery(input);
  if (!query) return [];
  try {
    const rows = await db.all<SearchHit>(
      `SELECT d.id AS id,
              d.kind AS kind,
              d.title AS title,
              d.parent_id AS parentId,
              snippet(documents_fts, 2, '', '', ' … ', 12) AS snippet
       FROM documents_fts
       JOIN documents d ON d.id = documents_fts.id
       WHERE documents_fts MATCH ?
       LIMIT 40`,
      [query],
    );
    return rows.map((row) => (row.kind === "library" ? { ...row, label: "Library" } : row));
  } catch {
    return [];
  }
}

async function insertNote(db: Sql, note: IndexNote): Promise<void> {
  await db.run(`INSERT INTO notes (id, scene_id, quote, body, created_at) VALUES (?, ?, ?, ?, ?)`, [
    note.id,
    note.sceneId,
    note.quote,
    note.body,
    note.createdAt,
  ]);
}

async function insertSnapshot(db: Sql, snapshot: IndexSnapshot): Promise<void> {
  await db.run(
    `INSERT INTO snapshots (id, scene_id, label, path, word_count, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    [
      snapshot.id,
      snapshot.sceneId,
      snapshot.label,
      snapshot.path,
      snapshot.wordCount,
      snapshot.createdAt,
    ],
  );
}
