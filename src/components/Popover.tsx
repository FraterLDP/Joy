import { useEffect, useRef, type ReactNode, type RefObject } from "react";

export function PopoverPanel({
  id,
  label,
  className = "",
  children,
  autoFocus = false,
}: {
  id: string;
  label: string;
  className?: string;
  children: ReactNode;
  autoFocus?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useFirstFocus(panel, autoFocus);
  return (
    <div ref={panel} id={id} className={`popover ${className}`} role="group" aria-label={label}>
      {children}
    </div>
  );
}

function useFirstFocus(panel: RefObject<HTMLDivElement | null>, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    panel.current
      ?.querySelector<HTMLElement>("select, input, button, textarea, [tabindex]")
      ?.focus();
  }, [panel, enabled]);
}
