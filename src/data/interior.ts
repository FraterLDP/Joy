/** Plain interiors. They change the exported book, not the app's screen. */
export const INTERIOR_STYLES = [
  {
    id: "plain",
    name: "Plain",
    detail: "The scene break you chose, and no running header.",
    bodySize: 11,
    titleSize: 13,
    leading: 16,
    sceneBreak: "",
    headers: false,
  },
  {
    id: "novel",
    name: "Novel",
    detail: "A centered chapter title, a spaced scene break, and a running header.",
    bodySize: 12,
    titleSize: 16,
    leading: 18,
    sceneBreak: "* * *",
    headers: true,
  },
  {
    id: "compact",
    name: "Compact",
    detail: "Smaller type, so more lines fit on a page.",
    bodySize: 10,
    titleSize: 12,
    leading: 13,
    sceneBreak: "#",
    headers: false,
  },
  {
    id: "large",
    name: "Large print",
    detail: "16 point type for readers with low vision. Use a 6 by 9 page or larger.",
    bodySize: 16,
    titleSize: 20,
    leading: 23,
    sceneBreak: "* * *",
    headers: false,
  },
] as const;

export type InteriorStyleId = (typeof INTERIOR_STYLES)[number]["id"];

export function interiorStyle(id: string | undefined) {
  return INTERIOR_STYLES.find((style) => style.id === id) ?? INTERIOR_STYLES[0];
}
