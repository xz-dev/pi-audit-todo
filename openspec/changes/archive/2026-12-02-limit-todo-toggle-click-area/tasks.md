## 1. Mouse hit testing

- [x] 1.1 Update `todo-overlay.mouse.test.ts` to dispatch clicks after rendering in the fullscreen fixture. Replace the far-right hit expectation with checks for the last displayed column and first blank column of the heading in both states and of the collapsed hint. Include a styled, wide-character label and a narrow render that truncates, and verify the new blank-column checks fail against the current row-wide handler with `npm test -- todo-overlay.mouse.test.ts`.
- [x] 1.2 In `todo-overlay.ts`, measure the final heading and hint spans using Pi's existing terminal-width helper and use them in the existing click handler. Run `npm test -- todo-overlay.mouse.test.ts todo-overlay.render.test.ts todo-overlay.shortcut.test.ts todo-overlay.lifecycle.test.ts`; verify blank clicks remain unhandled, the hint expands only while collapsed, and keyboard and other mouse behaviors remain unchanged.

## 2. User documentation

- [x] 2.1 Update the Collapsing section of `docs/overlay.md` and verify it describes clicks within the displayed heading or hint, ignores the empty space to their right, and leaves the documented shortcuts and terminal-mode behavior unchanged.
