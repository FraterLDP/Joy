import { useState } from "react";
import { PopoverPanel } from "@/components/Popover";
import { usePopover } from "@/components/usePopover";
import {
  PLOT_COLORS,
  PLOT_COLOR_NAMES,
  plotlineHeir,
  removePlotline,
  updatePlotline,
  type PlotBoard,
  type Plotline,
} from "@/data/plot";

export function PlotLineLabel({
  line,
  board,
  onSave,
}: {
  line: Plotline;
  board: PlotBoard;
  onSave: (board: PlotBoard) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(line.name);
  const [confirming, setConfirming] = useState(false);
  const { open, setOpen, anchor, trigger } = usePopover();
  const count = board.cards.filter((card) => card.plotlineId === line.id).length;
  const heir = plotlineHeir(board, line.id);
  const menuId = `plotline-menu-${line.id}`;

  function finish(commit: boolean) {
    setEditing(false);
    if (commit && name.trim() && name.trim() !== line.name) {
      onSave(updatePlotline(board, line.id, { name }));
    } else setName(line.name);
  }

  return (
    <div className="plot-label" style={{ borderLeftColor: line.color }}>
      {editing ? (
        <input
          className="plot-label-input"
          aria-label="Plot line name"
          value={name}
          autoFocus
          onFocus={(event) => event.target.select()}
          onChange={(event) => setName(event.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter") finish(true);
            if (event.key === "Escape") finish(false);
          }}
        />
      ) : (
        <button
          className="plot-label-name"
          type="button"
          title="Click to rename"
          aria-label={`Rename plot line ${line.name}`}
          onClick={() => {
            setName(line.name);
            setEditing(true);
          }}
        >
          {line.name}
        </button>
      )}
      <div className="pop-anchor" ref={anchor}>
        <button
          ref={trigger}
          className="icon-button plot-label-more"
          type="button"
          aria-label={`Plot line options for ${line.name}`}
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => {
            setConfirming(false);
            setOpen(!open);
          }}
        >
          ⋯
        </button>
        {open ? (
          <PopoverPanel id={menuId} label={`${line.name} options`} className="left padded">
            <button
              className="menu-item"
              type="button"
              onClick={() => {
                setOpen(false);
                setName(line.name);
                setEditing(true);
              }}
            >
              Rename
            </button>
            <div className="plot-swatches" role="group" aria-label="Plot line color">
              {PLOT_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  className="plot-swatch"
                  style={{ background: color }}
                  aria-label={PLOT_COLOR_NAMES[color] ?? color}
                  title={PLOT_COLOR_NAMES[color] ?? color}
                  aria-pressed={line.color === color}
                  onClick={() => onSave(updatePlotline(board, line.id, { color }))}
                />
              ))}
            </div>
            <div className="menu-sep" />
            {!heir ? (
              <p className="quiet">The board needs at least one plot line.</p>
            ) : confirming ? (
              <div className="plot-confirm">
                <p>
                  Delete {line.name}? Its {count} {count === 1 ? "card moves" : "cards move"} to{" "}
                  {heir.name}, in the same chapters.
                </p>
                <div className="actions">
                  <button
                    className="primary danger"
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onSave(removePlotline(board, line.id));
                    }}
                  >
                    Delete plot line
                  </button>
                  <button className="ghost" type="button" onClick={() => setConfirming(false)}>
                    Keep it
                  </button>
                </div>
              </div>
            ) : (
              <button
                className="menu-item"
                type="button"
                onClick={() => {
                  if (count > 0) {
                    setConfirming(true);
                    return;
                  }
                  setOpen(false);
                  onSave(removePlotline(board, line.id));
                }}
              >
                Delete plot line
              </button>
            )}
          </PopoverPanel>
        ) : null}
      </div>
    </div>
  );
}
