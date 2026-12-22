/** Where the caret was in each scene, on this computer. It is a convenience, not part of the book. */
const KEY = "joy-places";
const MOST = 300;

function readAll(): [string, number][] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(value) ? (value as [string, number][]) : [];
  } catch {
    return [];
  }
}

export function placeIn(sceneId: string): number | null {
  const found = readAll().find((item) => item[0] === sceneId)?.[1];
  return typeof found === "number" && found > 0 ? found : null;
}

export function keepPlace(sceneId: string, position: number): void {
  try {
    const rest = readAll().filter((item) => item[0] !== sceneId);
    localStorage.setItem(KEY, JSON.stringify([[sceneId, position], ...rest].slice(0, MOST)));
  } catch {
    /* The page still opens at its top. */
  }
}
