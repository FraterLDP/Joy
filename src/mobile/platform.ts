import { useSyncExternalStore } from "react";

export function phoneWidth() {
  return (
    (typeof window !== "undefined" &&
      "__TAURI_INTERNALS__" in window &&
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) ||
    (typeof matchMedia !== "undefined" && matchMedia("(max-width: 720px)").matches)
  );
}
function subscribe(listener: () => void) {
  const media = matchMedia("(max-width: 720px)");
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}
export function usePhone() {
  return useSyncExternalStore(subscribe, phoneWidth, () => false);
}
