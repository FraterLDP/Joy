import { useEffect, useRef, useState } from "react";
import {
  PLOT_COLORS,
  PLOT_COLOR_NAMES,
  PLOT_STATUSES,
  labelLink,
  linkCards,
  placeCard,
  removeCard,
  stepCard,
  unlink,
  type PlotBoard,
  type PlotCard,
} from "@/data/plot";

function splitTags(text: string): string[] {
  return text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Everything about one card, beside whichever view is open. */
export function CardPanel({
  board,
  card,
  cards,
  fresh,
  chapters,
  scenes,
  onChange,
  onOpenScene,
  onClose,
}: {
  board: PlotBoard;
  card: PlotCard;
  cards: PlotCard[];
  fresh: boolean;
  chapters: { id: string; title: string }[];
  scenes: { id: string; title: string; chapterId: string | null }[];
  /** `step` names what is being typed, so a run of letters undoes as one. */
  onChange: (board: PlotBoard, step?: string) => void;
  onOpenScene: (id: string) => void;
  onClose: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  // Typed text is kept as it is, so a comma being typed is not tidied away.
  const [typedTags, setTags] = useState(card.tags.join(", "));
  const tags = splitTags(typedTags).join() === card.tags.join() ? typedTags : card.tags.join(", ");
  const title = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!fresh) return;
    title.current?.focus();
    title.current?.select();
  }, [fresh]);

  const edit = (change: Partial<PlotCard>, step?: string) =>
    onChange(
      {
        ...board,
        cards: board.cards.map((item) => (item.id === card.id ? { ...item, ...change } : item)),
      },
      step,
    );
  const text = (key: "title" | "goal" | "pov" | "conflict") => ({
    value: card[key],
    onChange: (event: { target: { value: string } }) => edit({ [key]: event.target.value }, key),
  });

  const near = cards
    .filter((item) => item.chapterId === card.chapterId)
    .sort((a, b) => a.order - b.order);
  const earlier = stepCard(board, card.id, near, -1);
  const later = stepCard(board, card.id, near, 1);
  const links = (board.links ?? []).filter((link) => link.from === card.id || link.to === card.id);
  const other = (link: { from: string; to: string }) =>
    board.cards.find((item) => item.id === (link.from === card.id ? link.to : link.from));
  const linked = new Set(links.map((link) => other(link)?.id));
  const nearScenes = scenes.filter(
    (scene) => !card.chapterId || scene.chapterId === card.chapterId,
  );
  const chosen = scenes.find((scene) => scene.id === card.sceneId);
  const sceneChoices =
    chosen && !nearScenes.includes(chosen) ? [chosen, ...nearScenes] : nearScenes;

  return (
    <form
      className="plot-panel"
      aria-label="Plot card"
      onSubmit={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <header>
        <h2>Card</h2>
        <button className="icon-button" type="button" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>
      <label className="field">
        <span>Title</span>
        <input ref={title} {...text("title")} />
      </label>
      <label className="field">
        <span>What happens</span>
        <textarea rows={4} {...text("goal")} />
      </label>
      <label className="field">
        <span>What stands in the way</span>
        <textarea rows={2} {...text("conflict")} />
      </label>
      <label className="field">
        <span>Point of view</span>
        <input {...text("pov")} />
      </label>
      <div className="field">
        <span id="plot-status">Status</span>
        <div className="segmented" role="group" aria-labelledby="plot-status">
          {PLOT_STATUSES.map((status) => (
            <button
              key={status.id}
              type="button"
              aria-pressed={card.status === status.id}
              onClick={() => edit({ status: status.id })}
            >
              {status.label}
            </button>
          ))}
        </div>
      </div>

      <h3>Where it goes</h3>
      <label className="field">
        <span>Chapter</span>
        <select
          value={card.chapterId ?? ""}
          onChange={(event) =>
            onChange(placeCard(board, card.id, { chapterId: event.target.value || null }, null))
          }
        >
          <option value="">Unplaced</option>
          {chapters.map((chapter) => (
            <option key={chapter.id} value={chapter.id}>
              {chapter.title}
            </option>
          ))}
        </select>
      </label>
      <div className="actions">
        <button
          className="ghost"
          type="button"
          disabled={!earlier}
          onClick={() => earlier && onChange(earlier)}
        >
          Move earlier
        </button>
        <button
          className="ghost"
          type="button"
          disabled={!later}
          onClick={() => later && onChange(later)}
        >
          Move later
        </button>
      </div>
      <label className="field">
        <span>Plot line</span>
        <select
          value={card.plotlineId}
          onChange={(event) =>
            onChange(placeCard(board, card.id, { plotlineId: event.target.value }, null))
          }
        >
          {board.plotlines.map((line) => (
            <option key={line.id} value={line.id}>
              {line.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Scene</span>
        <select
          value={card.sceneId ?? ""}
          onChange={(event) => edit({ sceneId: event.target.value || null })}
        >
          <option value="">None</option>
          {sceneChoices.map((scene) => (
            <option key={scene.id} value={scene.id}>
              {scene.title}
            </option>
          ))}
        </select>
      </label>
      {chosen ? (
        <button className="ghost" type="button" onClick={() => onOpenScene(chosen.id)}>
          Open this scene
        </button>
      ) : null}

      <h3>Connected to</h3>
      {links.map((link) => (
        <div key={link.id} className="plot-link">
          <span>{other(link)?.title}</span>
          <button
            className="texty"
            type="button"
            aria-label={`Disconnect ${other(link)?.title ?? "card"}`}
            onClick={() => onChange(unlink(board, link.id))}
          >
            Remove
          </button>
          <input
            aria-label={`How it connects to ${other(link)?.title ?? "card"}`}
            placeholder="How? For example, leads to"
            value={link.label}
            onChange={(event) =>
              onChange(labelLink(board, link.id, event.target.value), `link-${link.id}`)
            }
          />
        </div>
      ))}
      <select
        aria-label="Connect to another card"
        value=""
        onChange={(event) =>
          onChange(linkCards(board, card.id, event.target.value, crypto.randomUUID()))
        }
      >
        <option value="">Choose a card…</option>
        {cards
          .filter((item) => item.id !== card.id && !linked.has(item.id))
          .map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
      </select>

      <h3>More</h3>
      <label className="field">
        <span>Tags, separated by commas</span>
        <input
          value={tags}
          onChange={(event) => {
            setTags(event.target.value);
            edit(
              {
                tags: splitTags(event.target.value),
              },
              "tags",
            );
          }}
        />
      </label>
      <div className="field">
        <span id="plot-color">Color</span>
        <div className="plot-swatches" role="group" aria-labelledby="plot-color">
          <button
            type="button"
            className="ghost"
            aria-pressed={!card.color}
            onClick={() => edit({ color: "" })}
          >
            Same as plot line
          </button>
          {PLOT_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              className="plot-swatch"
              style={{ background: color }}
              aria-label={PLOT_COLOR_NAMES[color] ?? color}
              title={PLOT_COLOR_NAMES[color] ?? color}
              aria-pressed={card.color === color}
              onClick={() => edit({ color })}
            />
          ))}
        </div>
      </div>
      {card.custom.map((field, index) => (
        <label key={index} className="field">
          <span>{field.key}</span>
          <textarea
            rows={2}
            value={field.value}
            onChange={(event) =>
              edit(
                {
                  custom: card.custom.map((item, at) =>
                    at === index ? { ...item, value: event.target.value } : item,
                  ),
                },
                `note-${index}`,
              )
            }
          />
        </label>
      ))}
      <button
        className="texty"
        type="button"
        onClick={() => edit({ custom: [...card.custom, { key: "Note", value: "" }] })}
      >
        Add a note
      </button>
      <footer>
        {confirming ? (
          <span className="plot-confirm inline" role="group" aria-label="Confirm delete">
            <span>Delete this card?</span>
            <button
              className="primary danger"
              type="button"
              onClick={() => {
                onClose();
                onChange(removeCard(board, card.id));
              }}
            >
              Delete
            </button>
            <button className="ghost" type="button" onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </span>
        ) : (
          <button className="texty" type="button" onClick={() => setConfirming(true)}>
            Delete card
          </button>
        )}
      </footer>
    </form>
  );
}
