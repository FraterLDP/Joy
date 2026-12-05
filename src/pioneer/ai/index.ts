import type { AiProvider } from "@/ai/stub";

export type { AiProvider };

export function moduleMarker(): string {
  return "JOY_PIONEER_AI_MODULE";
}

export function listProviders(): AiProvider[] {
  return [
    {
      id: "none",
      label: "Off",
      connected: false,
      summary: "Writing stays on this computer. Nothing is sent.",
    },
    {
      id: "local",
      label: "On this computer",
      connected: false,
      summary: "A later version can talk to a local model server. This version does not connect.",
    },
    {
      id: "apikey",
      label: "A key you supply",
      connected: false,
      summary: "A key would live in the system keychain, not in the project. Not connected yet.",
    },
    {
      id: "mcp",
      label: "MCP",
      connected: false,
      summary: "A desktop tool could connect later. Not connected yet.",
    },
  ];
}
