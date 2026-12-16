# todo-overlay Specification

## Purpose

Make the TODO overlay easy to reopen while preserving keyboard access and ordinary terminal mouse behavior.

## Requirements

### Requirement: Expand the TODO overlay by clicking the collapsed hint
In a Pi fullscreen TUI that supports widget mouse input, the collapsed TODO overlay SHALL show a clickable expand hint. An unmodified left click within the displayed span of the hint (including its prefix) SHALL expand the panel once; the hint row SHALL NOT act as an expand control when the panel is open. An unmodified left click within the displayed span of the heading (including its icon and task count) SHALL toggle either state.

#### Scenario: Click the hint while collapsed
- **WHEN** the TODO panel is collapsed in Pi fullscreen and the user left-clicks within the displayed hint below `Todos` without modifiers
- **THEN** the panel expands and shows its task rows; clicking the first task row afterward does not collapse it.

#### Scenario: Use the heading or keyboard as before
- **WHEN** the user left-clicks within the displayed heading without modifiers or presses the configured collapse shortcut
- **THEN** the panel toggles from either state. In fullscreen the collapsed hint advertises both the click and the configured key when the shortcut is enabled.

#### Scenario: Click immediately to the right of the displayed control
- **WHEN** the user left-clicks the first blank column after the heading in either state, or after the hint while collapsed
- **THEN** the panel stays in its current state and the TODO widget does not consume the click.

#### Scenario: Click the last displayed column of a localized or truncated control
- **WHEN** the user left-clicks without modifiers on the last displayed column of the heading or collapsed hint, including when the label contains wide characters or when a truncation marker occupies that column
- **THEN** the TODO widget consumes the click and performs the corresponding toggle or expand action.

#### Scenario: Use the hint with the shortcut disabled
- **WHEN** the panel is collapsed in fullscreen and `collapseKey` is `off`
- **THEN** the hint advertises a click without a key and an unmodified left click within its displayed span still expands it.

#### Scenario: No mouse dispatch
- **WHEN** the panel is collapsed in regular terminal mode or on a host without widget mouse support
- **THEN** the hint does not advertise a mouse action and shows the configured key, or the static collapsed label if that key is disabled.

#### Scenario: Other mouse input passes through
- **WHEN** the user scrolls, drags, clicks the spacer, or uses a modified or non-left click on the hint
- **THEN** the TODO widget does not consume the event or toggle the panel.

#### Scenario: Requirement statement continued
- **WHEN** the conditions already stated for this requirement hold
- **THEN** Each span SHALL cover the terminal columns from its first displayed glyph through its last, including any truncation marker. A click to the right of either span SHALL NOT toggle the panel or be consumed by the TODO widget. Modified clicks, other buttons, wheel, drag, task rows, and blank spacer rows SHALL retain their existing behavior.
