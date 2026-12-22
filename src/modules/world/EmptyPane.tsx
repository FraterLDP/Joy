import type { ReactNode } from "react";

/** A desk with nothing on it yet: what it is for, a small example, and one way to begin. */
export function EmptyPane({
  title,
  text,
  action,
  onAction,
  children,
}: {
  title: string;
  text: string;
  action: string;
  onAction: () => void;
  children: ReactNode;
}) {
  return (
    <div className="pane-empty">
      <h2>{title}</h2>
      <p>{text}</p>
      <svg viewBox="0 0 400 150" aria-hidden="true" stroke="currentColor" fill="none">
        {children}
      </svg>
      <button className="primary" type="button" onClick={onAction}>
        {action}
      </button>
    </div>
  );
}

export function Name({ x, y, text }: { x: number; y: number; text: string }) {
  return (
    <g>
      <circle cx={x} cy={y} r="6" fill="var(--accent, currentColor)" stroke="none" />
      <text x={x} y={y + 24} textAnchor="middle" stroke="none">
        {text}
      </text>
    </g>
  );
}
