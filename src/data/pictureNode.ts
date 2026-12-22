import { mergeAttributes, Node } from "@tiptap/core";

export interface PictureOptions {
  /** Gives an address the page can show. Null when the picture is not in the project. */
  show: (src: string) => Promise<string | null>;
}

/**
 * A picture in the prose. The Markdown keeps `![what it shows](assets/name.png)`. An address
 * Joy cannot show, such as one on the web, stays in the text and is never fetched.
 */
export const PictureNode = Node.create<PictureOptions>({
  name: "picture",
  group: "inline",
  inline: true,
  atom: true,
  draggable: true,
  selectable: true,
  addOptions() {
    return { show: () => Promise.resolve(null) };
  },
  addAttributes() {
    const kept = (name: string) => ({
      default: "",
      parseHTML: (element: HTMLElement) => element.getAttribute(`data-${name}`) ?? "",
      renderHTML: (attributes: Record<string, unknown>) => ({
        [`data-${name}`]: String(attributes[name] ?? ""),
      }),
    });
    return { src: kept("src"), alt: kept("alt"), title: kept("title") };
  },
  parseHTML() {
    return [{ tag: "span[data-src]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { class: "picture" })];
  },
  markdownTokenName: "image",
  parseMarkdown: (token, helpers) =>
    helpers.createNode("picture", {
      src: String(token.href ?? ""),
      alt: String(token.text ?? ""),
      title: String(token.title ?? ""),
    }),
  renderMarkdown: (node) => {
    const read = (name: string) => String(node.attrs?.[name] ?? "");
    const title = read("title") ? ` "${read("title").replaceAll('"', "'")}"` : "";
    return `![${read("alt").replace(/[[\]\n]/g, " ")}](${read("src")}${title})`;
  },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      let current = node;
      const dom = document.createElement("span");
      dom.className = "picture";
      dom.contentEditable = "false";
      const image = document.createElement("img");
      const missing = document.createElement("span");
      missing.className = "picture-missing";
      const caption = document.createElement("input");
      caption.className = "picture-alt";
      caption.placeholder = "Say what it shows, for readers who cannot see it";
      caption.setAttribute("aria-label", "What the picture shows");
      let shown = "";
      const draw = () => {
        const alt = String(current.attrs.alt ?? "");
        const src = String(current.attrs.src ?? "");
        image.alt = alt;
        if (document.activeElement !== caption) caption.value = alt;
        missing.textContent = `Picture not in this project: ${alt || src}`;
        if (src === shown) return;
        shown = src;
        dom.replaceChildren(missing);
        void this.options
          .show(src)
          .catch(() => null)
          .then((address) => {
            if (!address || shown !== src) return;
            image.src = address;
            dom.replaceChildren(image, caption);
          });
      };
      caption.addEventListener("change", () => {
        const at = getPos();
        if (typeof at !== "number") return;
        editor.view.dispatch(editor.state.tr.setNodeAttribute(at, "alt", caption.value.trim()));
      });
      caption.addEventListener("keydown", (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        caption.blur();
        editor.commands.focus();
      });
      draw();
      return {
        dom,
        update(next) {
          if (next.type !== current.type) return false;
          current = next;
          draw();
          return true;
        },
        selectNode: () => dom.classList.add("chosen"),
        deselectNode: () => dom.classList.remove("chosen"),
        stopEvent: (event) => event.target === caption,
        ignoreMutation: () => true,
      };
    };
  },
});
