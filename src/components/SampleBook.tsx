import { errorMessage } from "@/lib/message";
import { useProject } from "@/state/project";

/** Opens a short finished-enough book as an ordinary project, for someone with nothing to import. */
export function SampleBook({ folder }: { folder?: () => Promise<string | null> }) {
  const createProject = useProject((state) => state.createProject);
  const busy = useProject((state) => state.busy);

  async function open() {
    try {
      const { SAMPLE_NAME, sampleBook } = await import("@/data/sampleBook");
      await createProject(SAMPLE_NAME, sampleBook, (await folder?.()) ?? undefined);
    } catch (error) {
      useProject.setState({ error: errorMessage(error) });
    }
  }

  return (
    <button className="texty" type="button" disabled={busy} onClick={() => void open()}>
      Try a sample book
    </button>
  );
}
