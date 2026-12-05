import type { ReactNode } from "react";
import type { Features } from "@/data/types";
import type { Section } from "@/state/ui";
import { IconBrainstorm, IconCompose, IconPlot, IconSettings, IconWorld } from "./Icons";

export function Rail({
  section,
  features,
  onSection,
  onToggle,
}: {
  section: Section;
  features: Features;
  onSection: (section: Section) => void;
  onToggle: () => void;
}) {
  const items: { id: Section; label: string; icon: ReactNode; show: boolean }[] = [
    { id: "composition", label: "Composition", icon: <IconCompose />, show: true },
    { id: "plot", label: "Plot", icon: <IconPlot />, show: features.plot },
    { id: "world", label: "World", icon: <IconWorld />, show: features.world },
    { id: "brainstorm", label: "Brainstorm", icon: <IconBrainstorm />, show: features.brainstorm },
  ];
  return (
    <nav className="rail" aria-label="Sections">
      {items
        .filter((item) => item.show)
        .map((item) => (
          <button
            key={item.id}
            type="button"
            aria-label={item.label}
            title={item.label}
            aria-current={section === item.id ? "page" : undefined}
            onClick={() => onSection(item.id)}
          >
            {item.icon}
          </button>
        ))}
      <div className="spacer" />
      <button type="button" aria-label="Hide the rail" title="Hide the rail" onClick={onToggle}>
        ⟨
      </button>
      <button
        type="button"
        aria-label="Settings"
        title="Settings"
        aria-current={section === "settings" ? "page" : undefined}
        onClick={() => onSection("settings")}
      >
        <IconSettings />
      </button>
    </nav>
  );
}
