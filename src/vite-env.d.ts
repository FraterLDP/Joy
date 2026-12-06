/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_JOY_EDITION: "classic" | "pioneer";
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
