import type { ReactNode } from "react";

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      {children}
    </svg>
  );
}

const common = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

export function IconCompose() {
  return (
    <Icon>
      <path
        {...common}
        d="M5 19.5 16.8 7.7a2 2 0 0 0 0-2.8l-.7-.7a2 2 0 0 0-2.8 0L4.5 13.2 4 20l6.8-.5"
      />
      <path {...common} d="M13.2 6.2 17.8 10.8" />
    </Icon>
  );
}

export function IconPlot() {
  return (
    <Icon>
      <path {...common} d="M5 19V9" />
      <path {...common} d="M12 19V5" />
      <path {...common} d="M19 19v-7" />
    </Icon>
  );
}

export function IconWorld() {
  return (
    <Icon>
      <circle {...common} cx="12" cy="12" r="8" />
      <path {...common} d="M4 12h16" />
      <path {...common} d="M12 4c2.4 2.6 2.4 13 0 16-2.4-3-2.4-13.4 0-16Z" />
    </Icon>
  );
}

export function IconBrainstorm() {
  return (
    <Icon>
      <path {...common} d="M9 18.5h6" />
      <path {...common} d="M10 21h4" />
      <path
        {...common}
        d="M8 15.5a5.5 5.5 0 1 1 8.2-4.8c.8.3 1.3 1 1.3 1.9 0 1.1-.9 2-2 2H9.2c-.7 0-1.2.5-1.2 1.2 0 .9.4 1.5 1 1.7"
      />
    </Icon>
  );
}

export function IconSettings() {
  return (
    <Icon>
      <circle {...common} cx="12" cy="12" r="3" />
      <path
        {...common}
        d="M12 4.5v2.2M12 17.3V19.5M4.5 12h2.2M17.3 12H19.5M6.7 6.7l1.6 1.6M15.7 15.7l1.6 1.6M17.3 6.7l-1.6 1.6M8.3 15.7l-1.6 1.6"
      />
    </Icon>
  );
}
