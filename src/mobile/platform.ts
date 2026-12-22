import { useSyncExternalStore } from "react";

/** The desktop window cannot be this narrow, so a narrow page is a phone. */
const NARROW = "(max-width: 720px)";

/** True inside the installed phone or tablet app, whatever its width. */
export function phoneApp(): boolean {
  return "__TAURI_INTERNALS__" in window && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function isPhone(): boolean {
  return phoneApp() || matchMedia(NARROW).matches;
}

function subscribe(listener: () => void) {
  const media = matchMedia(NARROW);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

export function usePhone(): boolean {
  return useSyncExternalStore(subscribe, isPhone, () => false);
}
