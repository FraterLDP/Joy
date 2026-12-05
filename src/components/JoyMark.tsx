/**
 * Joy's "Rocking J" mark: a J with a top bar over a rocker, drawn like a ranch brand.
 * Plain inline SVG so the Classic build needs no network assets. The tile follows the
 * accent token (--ember), so it is #2048ff in light and #5b7cff in dark.
 */
export function JoyMark({ size = 22, className }: { size?: number; className?: string }) {
  return (
    <svg
      className={className ? `joy-mark ${className}` : "joy-mark"}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="64" height="64" rx="15" fill="var(--ember)" />
      <g fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round">
        <path d="M27 13H45" />
        <path d="M38 13V30a9 9 0 0 1-18 0" />
        <path d="M16 49Q32 58 48 49" />
      </g>
    </svg>
  );
}
