import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUi } from "@/state/ui";
import { applyWritingFont, writingFontStack } from "./writingFont";

describe("writing font", () => {
  const memory = new Map<string, string>();

  beforeEach(() => {
    memory.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, value),
      removeItem: (key: string) => memory.delete(key),
    });
    useUi.setState({
      theme: "system",
      railHidden: false,
      typewriter: false,
      writingFont: "",
      writingSize: 0,
    });
  });

  it("keeps Newsreader until a bundled face is chosen, and remembers it on this computer", () => {
    expect(writingFontStack("")).toBe("");
    expect(writingFontStack("literata")).toContain("Literata");
    expect(writingFontStack("nope")).toBe("");
    useUi.getState().setWritingFont("literata");
    useUi.getState().setWritingSize(22);
    useUi.getState().setTheme("dark");
    const saved = JSON.parse(memory.get("joy-ui") ?? "{}") as {
      writingFont?: string;
      writingSize?: number;
      theme?: string;
    };
    expect(saved.writingFont).toBe("literata");
    expect(saved.writingSize).toBe(22);
    expect(saved.theme).toBe("dark");
    useUi.setState({ writingFont: "", writingSize: 0, theme: "system" });
    useUi.getState().hydrate();
    expect(useUi.getState().writingFont).toBe("literata");
    expect(useUi.getState().writingSize).toBe(22);
    expect(useUi.getState().theme).toBe("dark");
  });

  it("ignores an unknown face and keeps the current size for the middle step", () => {
    memory.set(
      "joy-ui",
      JSON.stringify({ theme: "light", writingFont: "comic-sans", writingSize: 99 }),
    );
    useUi.getState().hydrate();
    expect(useUi.getState().writingFont).toBe("");
    expect(useUi.getState().writingSize).toBe(0);
    expect(useUi.getState().theme).toBe("light");
    useUi.getState().setWritingSize(19);
    expect(useUi.getState().writingSize).toBe(0);
    expect(JSON.parse(memory.get("joy-ui") ?? "{}").writingSize).toBeUndefined();
  });

  it("sets the writing variables and clears them for the default", () => {
    const props = new Map<string, string>();
    const root = {
      style: {
        setProperty: (name: string, value: string) => props.set(name, value),
        removeProperty: (name: string) => props.delete(name),
      },
    };
    applyWritingFont("eb-garamond", 16, root);
    expect(props.get("--font-writing")).toContain("EB Garamond");
    expect(props.get("--font-writing-size")).toBe("16px");
    applyWritingFont("", 0, root);
    expect(props.has("--font-writing")).toBe(false);
    expect(props.has("--font-writing-size")).toBe(false);
  });
});
