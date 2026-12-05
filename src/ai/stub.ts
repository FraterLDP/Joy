export interface AiProvider {
  id: "none" | "local" | "apikey" | "mcp";
  label: string;
  connected: boolean;
  summary: string;
}

export function moduleMarker(): string {
  return "classic";
}

export function listProviders(): AiProvider[] {
  return [
    {
      id: "none",
      label: "Not included",
      connected: false,
      summary: "This build has no AI module and no network permission.",
    },
  ];
}
