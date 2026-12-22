import { scenesIn } from "@/data/importTarget";
import type { ImportedChapter } from "@/data/importText";
import { countWords } from "@/data/words";

/** What an import found: front matter to keep or leave, then each chapter with its size. */
export function ChapterList({
  chapters,
  keepFront,
  onKeepFront,
}: {
  chapters: ImportedChapter[];
  keepFront: boolean;
  onKeepFront: (keep: boolean) => void;
}) {
  const front = chapters.find((chapter) => chapter.frontMatter);
  const body = chapters.filter((chapter) => !chapter.frontMatter);
  const words = body.reduce((sum, chapter) => sum + countWords(chapter.body), 0);
  const scenes = body.reduce((sum, chapter) => sum + scenesIn(chapter).length, 0);
  return (
    <>
      <p role="status">
        Found {count(body.length, "chapter")}. {count(scenes, "scene")}, {count(words, "word")}.
      </p>
      {front ? (
        <label className="import-front">
          <input
            type="checkbox"
            checked={keepFront}
            onChange={(event) => onKeepFront(event.target.checked)}
          />
          <span>
            {front.title}{" "}
            <span className="quiet">
              {count(countWords(front.body), "word")} · title page, copyright and anything else
              before the first chapter
            </span>
          </span>
        </label>
      ) : null}
      <ul className="recent import-chapters" aria-label="Chapters found" tabIndex={0}>
        {body.map((chapter, index) => (
          <li key={`${index}-${chapter.title}`}>
            {chapter.title}{" "}
            <span className="quiet">
              {count(countWords(chapter.body), "word")} · {count(scenesIn(chapter).length, "scene")}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function count(value: number, noun: string): string {
  return `${value.toLocaleString()} ${noun}${value === 1 ? "" : "s"}`;
}
