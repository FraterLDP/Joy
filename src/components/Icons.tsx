import type { ReactNode } from "react";

function Icon({ children, size = 18 }: { children: ReactNode; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      {children}
    </svg>
  );
}

const common = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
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

export function IconDesign() {
  return (
    <Icon>
      <path
        {...common}
        d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5Z"
      />
      <path {...common} d="M12 6.5v13" />
      <path {...common} d="M6.7 9.2c1 0 1.9.2 2.7.5M6.7 12.7c1 0 1.9.2 2.7.5" />
    </Icon>
  );
}

export function IconPublish() {
  return (
    <Icon>
      <path {...common} d="M12 15V4" />
      <path {...common} d="m7.5 8.5 4.5-4.5 4.5 4.5" />
      <path {...common} d="M5 14v4.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V14" />
    </Icon>
  );
}

export function IconLibrary() {
  return (
    <Icon>
      <path {...common} d="M5 19.5V5.5A1.5 1.5 0 0 1 6.5 4h2A1.5 1.5 0 0 1 10 5.5v14" />
      <path {...common} d="M10 19.5V7a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 15 7v12.5" />
      <path
        {...common}
        d="m15 19.5 3.6-13.2a1.2 1.2 0 0 1 1.5-.8l1 .3a1.2 1.2 0 0 1 .8 1.5L18.5 19.5"
      />
      <path {...common} d="M4 19.5h16.5" />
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

export function IconSearch() {
  return (
    <Icon size={15}>
      <circle {...common} cx="11" cy="11" r="6.5" />
      <path {...common} d="m20 20-4-4" />
    </Icon>
  );
}

export function IconClock() {
  return (
    <Icon size={15}>
      <circle {...common} cx="12" cy="12" r="8.5" />
      <path {...common} d="M12 7v5l3 2" />
    </Icon>
  );
}

export function IconFocus() {
  return (
    <Icon size={15}>
      <path {...common} d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" />
      <circle {...common} cx="12" cy="12" r="2.5" />
    </Icon>
  );
}

export function IconSidebar() {
  return (
    <Icon size={17}>
      <rect {...common} x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <path {...common} d="M9.5 4.5v15" />
    </Icon>
  );
}

export function IconPlus() {
  return (
    <Icon size={15}>
      <path {...common} d="M12 5v14M5 12h14" />
    </Icon>
  );
}

/** Blank Slate: a clean sheet with a spark at its corner. */
export function IconSlate() {
  return (
    <Icon>
      <path
        {...common}
        d="M6.5 4h7.5l4 4v10.5a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 18.5v-13A1.5 1.5 0 0 1 6.5 4Z"
      />
      <path {...common} d="M9 13.5h6M9 16.5h3.5" />
      <path {...common} d="M10.5 6.8v3M9 8.3h3" />
    </Icon>
  );
}
