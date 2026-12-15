import { useEffect, useState } from "react";
import { styleReport, type StyleCounts, type StyleReport } from "@/data/styleReport";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";

/** A plain count of the book. It does not change the manuscript. */
export function StyleReportPanel({ bookId, onClose }: { bookId: string; onClose: () => void }) {
  const opened = useProject((state) => state.opened);
  const [report, setReport] = useState<StyleReport | null>(null);

  useEffect(() => {
    if (!opened) return;
    let live = true;
    const load = async () => {
      const nodes = opened.nodes;
      const chapters = nodes
        .filter((node) => node.kind === "chapter" && node.parentId === bookId)
        .sort((a, b) => a.order - b.order);
      const client = await projectApi();
      const rows = [];
      for (const chapter of chapters) {
        const scenes = nodes
          .filter((node) => node.kind === "scene" && node.parentId === chapter.id)
          .sort((a, b) => a.order - b.order);
        const parts = [];
        for (const scene of scenes) {
          parts.push((await client.readScene(opened.path, scene.id)).body);
        }
        rows.push({ title: chapter.title, text: parts.join("\n") });
      }
      if (live) setReport(styleReport(rows));
    };
    void load();
    return () => {
      live = false;
    };
  }, [bookId, opened]);

  return (
    <section aria-label="Style report">
      <header className="compare-head">
        <button className="ghost" type="button" onClick={onClose}>
          Back to the page
        </button>
        <span>Style report</span>
      </header>
      <p className="quiet">A count of the manuscript. Nothing here is changed.</p>
      {!report || report.book.words === 0 ? <p className="quiet">Nothing to count.</p> : null}
      {report && report.book.words > 0 ? (
        <>
          <h2>Whole book</h2>
          <StyleLines counts={report.book} />
          {report.chapters.map((chapter, index) => (
            <div key={`${chapter.title}-${index}`}>
              <h2>{chapter.title}</h2>
              <StyleLines counts={chapter.counts} />
            </div>
          ))}
        </>
      ) : null}
    </section>
  );
}

function StyleLines({ counts }: { counts: StyleCounts }) {
  const ease = counts.fleschEase === null ? "—" : String(counts.fleschEase);
  const grade = counts.fleschGrade === null ? "—" : String(counts.fleschGrade);
  const lines = [
    `${counts.words} words, ${counts.sentences} sentences. Dialogue ${Math.round(counts.dialogueRatio * 100)}%. Reading ease ${ease}. Grade ${grade}.`,
    hitLine("Adverbs", counts.adverbs),
    hitLine("Filter words", counts.filterWords),
    hitLine("Often", counts.overused),
    hitLine("Repeated", counts.phrases),
    ...counts.longSentences.map(
      (sentence) => `Long sentence, ${sentence.words} words: ${sentence.text}`,
    ),
  ].filter(Boolean);
  return (
    <ul className="event-list">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

function hitLine(label: string, hits: { text: string; count: number }[]): string {
  if (!hits.length) return "";
  return `${label}: ${hits.map((hit) => `${hit.text} ${hit.count}`).join(", ")}.`;
}
