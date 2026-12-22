import { useCallback, useEffect, useRef, useState } from "react";
import type { BeatTemplate, PlotBoard } from "@/data/plot";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";

const UNDO_STEPS = 60;

/** The open project's board: loads it, saves each change in turn, and can step back. */
export function usePlotBoard(path: string | null) {
  const [board, setBoard] = useState<PlotBoard | null>(null);
  const [sheets, setSheets] = useState<BeatTemplate[]>([]);
  const [past, setPast] = useState<PlotBoard[]>([]);
  const [error, setError] = useState("");
  const lastStep = useRef<string | null>(null);
  const writes = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    if (!path) return;
    let live = true;
    void (async () => {
      try {
        const api = await projectApi();
        const [nextBoard, nextSheets] = await Promise.all([
          api.loadBoard(path),
          api.loadPlotTemplates(path),
        ]);
        if (!live) return;
        setBoard(nextBoard);
        setSheets(nextSheets);
        setPast([]);
      } catch (failure) {
        if (live) setError(errorMessage(failure));
      }
    })();
    return () => {
      live = false;
    };
  }, [path]);

  // One write at a time, in order, so a slow one can't land on top of a newer one.
  const write = useCallback(
    (next: PlotBoard) => {
      if (!path) return Promise.resolve();
      setBoard(next);
      writes.current = writes.current.then(async () => {
        try {
          await (await projectApi()).writeBoard(path, next);
          setError("");
        } catch (failure) {
          setError(`The plot was not saved. ${errorMessage(failure)}`);
        }
      });
      return writes.current;
    },
    [path],
  );

  const change = useCallback(
    (next: PlotBoard, step?: string) => {
      if (!board || next === board) return Promise.resolve();
      if (!step || step !== lastStep.current)
        setPast((steps) => [...steps.slice(1 - UNDO_STEPS), board]);
      lastStep.current = step ?? null;
      return write(next);
    },
    [board, write],
  );

  const undo = useCallback(() => {
    const before = past.at(-1);
    if (!before) return;
    setPast(past.slice(0, -1));
    lastStep.current = null;
    void write(before);
  }, [past, write]);

  const saveSheet = useCallback(
    async (template: BeatTemplate) => {
      if (!path) return;
      const next = [...sheets, template];
      setSheets(next);
      try {
        await (await projectApi()).writePlotTemplates(path, next);
      } catch (failure) {
        setError(errorMessage(failure));
      }
    },
    [path, sheets],
  );

  return { board, sheets, error, change, undo, canUndo: past.length > 0, saveSheet };
}
