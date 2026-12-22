import type { ReactNode } from "react";
import { usePhone } from "@/mobile/platform";
import { FocusControl } from "./FocusBar";

/** The 48px bar at the top of each desk. The Focus button always sits at its right end. */
export function TopBar({
  children,
  focus = "ghost",
}: {
  children: ReactNode;
  focus?: "primary" | "ghost";
}) {
  // The phone starts a sitting from its More tab.
  const phone = usePhone();
  return (
    <header className="topbar">
      {children}
      {phone ? null : <FocusControl variant={focus} />}
    </header>
  );
}

/** A desk with a plain titled top bar and a scrolling body. */
export function Desk({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="view">
      <TopBar>
        <span className="topbar-title">{title}</span>
        <span className="spacer" />
      </TopBar>
      <div className="view-body">{children}</div>
    </div>
  );
}
