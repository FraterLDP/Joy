import {
  prepareAsk as prepare,
  type AiHost,
  type AiPacket,
  type AskInput,
  type PrivacyLevel,
  type SendOptions,
} from "@/data/aiPolicy";

export interface AiProvider {
  id: "none" | "local" | "apikey" | "mcp";
  label: string;
  connected: boolean;
  summary: string;
}

export type { AiHost, AiPacket, PrivacyLevel };

export function moduleMarker(): string {
  return "classic";
}

export function aiAvailable(): boolean {
  return false;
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

export function prepareAsk(input: Omit<AskInput, "edition">) {
  return prepare({ ...input, edition: "classic" });
}

export async function sendPacket(..._ignored: [AiPacket, SendOptions]): Promise<string> {
  void _ignored;
  return "This build has no AI. Nothing is sent.";
}

export function holdKey(..._ignored: [string, string]) {
  void _ignored;
}

export async function rememberKey(..._ignored: [string]): Promise<string | null> {
  void _ignored;
  return null;
}

export function currentKey(..._ignored: [string]): string | null {
  void _ignored;
  return null;
}

export function AiSettings() {
  return (
    <section>
      <h2>AI</h2>
      <p>This build has no AI. Nothing is sent.</p>
    </section>
  );
}
