/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_JOY_EDITION: "classic" | "pioneer";
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module "@joy/dict-en-gb/index.aff?raw" {
  const value: string;
  export default value;
}

declare module "@joy/dict-en-gb/index.dic?raw" {
  const value: string;
  export default value;
}

declare module "@joy/dict-en/index.aff?raw" {
  const content: string;
  export default content;
}

declare module "@joy/dict-en/index.dic?raw" {
  const content: string;
  export default content;
}

declare module "nspell" {
  export interface NSpell {
    correct(word: string): boolean;
    suggest(word: string): string[];
    add(word: string): NSpell;
  }
  export default function nspell(aff: string | Uint8Array, dic: string | Uint8Array): NSpell;
}
