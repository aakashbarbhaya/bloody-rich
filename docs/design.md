# Design

## Playground

Keep the editor above the inspector at every width. Use 8, 16 and 32 px spacing, gutters of `clamp(16px, 4vw, 48px)`, one-pixel hairlines and square or 2 px corners. Use the system monospace stack for the interface and code, tabular numbers and spaced uppercase tabs. Document text uses the proportional system face. The active tab has a thicker underline, pressed buttons a red fill and underline, mixed marks a dashed border and refused calls the word **Refused**. No motion is required.

Announce a refused call once and the save status when it changes. Do not announce successful calls or the autosave countdown. Text beside a field describes the field and is not a live region, except in the link dialog, which makes the rest of the page inert.

Dark is the default. Follow `prefers-color-scheme: light` for light. The ground, document and toolbar are `#0a0a0a`, `#111111`, `#161616` in dark and `#f6f5f2`, `#ffffff`, `#efeeeb` in light. Hairlines (`#2a2a2a` or `#d8d6d2`) separate regions. Use the stronger control border below for fields.

Contrast ratios are in ground, document, toolbar order. Text and glyphs need 4.5 to 1, borders and focus 3 to 1.

| Role | Dark | Light |
| --- | --- | --- |
| Ink | `#f2f2f2` 17.68 / 16.87 / 16.16 | `#141414` 16.90 / 18.42 / 15.88 |
| Secondary ink | `#8a8a8a` 5.73 / 5.47 / 5.24 | `#626262` 5.59 / 6.10 / 5.26 |
| Links, refusals, JSON keys | `#f4475f` 5.57 / 5.32 / 5.10 | `#b51530` 6.18 / 6.74 / 5.81 |
| Control border | `#777777` 4.42 / 4.22 / 4.04 | `#777777` 4.11 / 4.48 / 3.86 |
| Focus, caret, active tab | `#dc1f3a` 4.05 / 3.87 / 3.71 | `#dc1f3a` 4.48 / 4.88 / 4.21 |
| White on pressed red | 4.88 | 4.88 |
| Ink on selection | `#52222b` 11.56 | `#ffd7df` 14.07 |
