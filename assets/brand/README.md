# Satomoto Flow — Electric Lightning Conduit brand kit

Mark-only `$` + `₿` conduit emblem (no wordmark text beside the mark).

## Files

| File | Use |
| --- | --- |
| `icon-mark-dark.svg` | Dark / obsidian surface mark |
| `icon-mark-light.svg` | Light surface mark |
| `icon-mark-animated-dark.svg` | Dark mark with idle electric pulse |
| `icon-mark-animated-light.svg` | Light mark with idle electric pulse |
| `icon-mark-transparent.svg` | Transparent ground (stroke-only badge) |
| `safari-pinned-tab.svg` | Monochrome Safari pinned-tab silhouette |
| `icon-512.png` | Raster master |

## Geometry

- ViewBox: `0 0 128 128`
- Fit: `translate(64 64) scale(0.88) translate(-71 -63)` (`scale(0.90)` + stroke `9.5` for tiny favicons)
- Stroke: `6.5` standard, `stroke-linecap/linejoin="round"`
- Conduit pathLength: `219.88`
- Pulse: `stroke-dasharray: 32 219.88`, 3s `cubic-bezier(0.22, 1, 0.36, 1)`, respects `prefers-reduced-motion`

## Regenerate

```bash
node scripts/generate-brand-icons.mjs
```

Copies refreshed assets into `apps/dashboard/public/` and `apps/checkout/public/`.
