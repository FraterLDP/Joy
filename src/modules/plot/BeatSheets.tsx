import { useState } from "react";
import { PopoverPanel } from "@/components/Popover";
import { usePopover } from "@/components/usePopover";
import { useForm } from "@/state/form";
import { BEAT_TEMPLATES, type BeatTemplate, type Plotline } from "@/data/plot";

/** Ready-made story shapes. Choosing one lays its beats out as cards. */
export function BeatSheets({
  custom,
  plotlines,
  onApply,
  onSaveSheet,
}: {
  custom: BeatTemplate[];
  plotlines: Plotline[];
  onApply: (template: BeatTemplate, plotlineId: string) => void;
  onSaveSheet: (template: BeatTemplate) => void;
}) {
  const { open, setOpen, anchor, trigger } = usePopover();
  const [chosenLine, setChosenLine] = useState("");
  const form = useForm();
  const [name, setName] = useState("");
  const [beats, setBeats] = useState("");
  const lineId = plotlines.some((line) => line.id === chosenLine)
    ? chosenLine
    : (plotlines[0]?.id ?? "");
  const lines = beats
    .split("\n")
    .map((part) => part.trim())
    .filter(Boolean);
  return (
    <div className="pop-anchor" ref={anchor}>
      <button
        ref={trigger}
        className="ghost"
        type="button"
        aria-expanded={open}
        aria-controls="beat-sheets"
        onClick={() => setOpen(!open)}
      >
        Beat sheets
      </button>
      {open ? (
        <PopoverPanel id="beat-sheets" label="Beat sheets" className="left padded beat-sheets">
          <p className="quiet">
            A beat sheet is a ready-made story shape. Choose one to add its beats as cards.
          </p>
          {plotlines.length > 1 ? (
            <label className="field">
              <span>Add them to</span>
              <select value={lineId} onChange={(event) => setChosenLine(event.target.value)}>
                {plotlines.map((line) => (
                  <option key={line.id} value={line.id}>
                    {line.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <div className="beat-list">
            {[...custom, ...form.beats, ...BEAT_TEMPLATES].map((template) => (
              <button
                key={template.id}
                className="menu-item"
                type="button"
                title={template.beats.map((beat) => beat.name).join(", ")}
                onClick={() => {
                  setOpen(false);
                  onApply(template, lineId);
                }}
              >
                <span>{template.name}</span>
                <span className="quiet">{template.beats.length} beats</span>
              </button>
            ))}
          </div>
          <details>
            <summary>Make your own</summary>
            <label className="field">
              <span>Beat sheet name</span>
              <input value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <label className="field">
              <span>Beats, one on each line</span>
              <textarea rows={5} value={beats} onChange={(event) => setBeats(event.target.value)} />
            </label>
            <button
              className="ghost"
              type="button"
              disabled={!name.trim() || lines.length === 0}
              onClick={() => {
                onSaveSheet({
                  id: crypto.randomUUID(),
                  name: name.trim(),
                  beats: lines.map((line) => ({ name: line, detail: "" })),
                });
                setName("");
                setBeats("");
              }}
            >
              Save beat sheet
            </button>
          </details>
        </PopoverPanel>
      ) : null}
    </div>
  );
}
