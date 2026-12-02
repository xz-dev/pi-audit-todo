## Context

See [proposal.md](proposal.md) for the motivation. `TodoOverlay` renders the heading at local row 0 and the hint at row 1 only while collapsed. Both rows are left-aligned and truncated to the widget width. Pi supplies component-local `x` and `y` coordinates, but the toggle handler currently uses only `y`.

## Goals / Non-Goals

**Goals:**
- Derive the two click boundaries from what the widget actually rendered, including after localization and resizing.
- Keep hit testing inside the TODO widget and leave outside clicks unhandled.

**Non-Goals:**
- Change Pi's mouse dispatch, the widget layout, or keyboard behavior.
- Add a generic hit-testing abstraction or any dependency.

## Decisions

- **Measure the final rendered lines using Pi's `visibleWidth`.** Measure the unpadded heading and, when shown, the hint after styling and truncation. This counts terminal columns rather than JavaScript string units and ignores ANSI styling. Measuring the untranslated text, raw string length, or entire widget width would give the wrong range for some labels or layouts.
- **Refresh the two widths on render; use them in the existing handler.** A click must pass the existing button, modifier, and row/state checks and satisfy `0 <= event.x < renderedWidth` for that row. Outside clicks return unhandled before toggling. Record no hint width when the hint is absent and no active widths for an empty render. Measuring as part of rendering avoids rebuilding the layout on each click or guessing the width from the mouse event.

## Risks / Trade-offs

- [Stale hit area after resize or state change] → Replace widths on each render and keep the collapsed-state guard so the hint cannot trigger again before the next render.
- [Off-by-one errors or wide localized glyphs] → Exercise the final displayed column and the immediately following blank column, using actual rendered lines in the mouse fixtures.
