# Joy's mark: Rocking J

A J with a top bar over a rocker, read the way frontier ranch brands were read ("Rocking J").
One cobalt tile, one white mark.

| File                                             | Use                                                                                                                                                                  |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `joy-mark.svg`                                   | The mark on its 64-unit grid. Source for every size from 32px up.                                                                                                    |
| `joy-mark-small.svg`                             | 16 and 24px variant: 5.5-unit strokes instead of 6, a larger J and a wider rocker, so it stays open at small sizes. Also the browser favicon (`public/favicon.svg`). |
| `joy-icon-1024.png`                              | 1024px render of `joy-mark.svg`, the source for `tauri icon`. A copy sits at `src-tauri/app-icon.png`, the command's default input.                                  |
| `joy-icon-small-16.png`, `joy-icon-small-24.png` | Renders of the small variant, used for the 16 and 24px entries of `src-tauri/icons/icon.ico`.                                                                        |

Colours: tile `#2048ff` (the light accent). OS icons do not follow the app theme, so they always use the light tile.
Inside the app the mark is the inline `JoyMark` component (`src/components/JoyMark.tsx`), whose tile follows the accent token: `#2048ff` in light, `#5b7cff` in dark. It loads nothing from the network.

## Rebuilding the app icons

1. `npx tauri icon docs/brand/joy-icon-1024.png -o src-tauri/icons`
2. Replace the 16 and 24px entries of `src-tauri/icons/icon.ico` with `joy-icon-small-16.png` and `joy-icon-small-24.png` (any ICO tool; Pillow's `save(..., sizes=..., append_images=...)` works).

Classic and Pioneer share these icons: `tauri.pioneer.conf.json` is merged over `tauri.conf.json` and does not set its own `bundle.icon`.
