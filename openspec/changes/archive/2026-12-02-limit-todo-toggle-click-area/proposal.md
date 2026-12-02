## Why

The TODO widget currently responds to clicks across the entire heading and collapsed hint rows, including the empty space to the right. This makes it easy to collapse or expand the panel by accident when aiming at blank terminal space.

## What Changes

- In Pi fullscreen, an unmodified left click toggles the panel only within the displayed heading, or expands it within the displayed collapsed hint. The heading includes its icon and task count; the hint includes its prefix.
- Blank columns to the right of either control do not toggle the panel, and the TODO widget does not consume those clicks.
- Preserve the keyboard shortcut, hint wording, task-row behavior, and handling of other mouse input.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `todo-overlay`: Replace whole-row mouse activation with activation limited to the visible span of the heading and collapsed hint.

## Impact

- `todo-overlay.ts`: fullscreen mouse hit testing for the heading and collapsed hint.
- `todo-overlay.mouse.test.ts` and `docs/overlay.md`: update the tests and user documentation to describe the new click boundary.
- No changes to dependencies, settings, keyboard bindings, or translations.
