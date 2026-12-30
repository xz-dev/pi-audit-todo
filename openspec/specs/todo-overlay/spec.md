# todo-overlay Specification

## Purpose

Make the TODO overlay and its hidden task sections easy to open while preserving keyboard access and ordinary terminal mouse behavior.

## Requirements

### Requirement: Show unfinished work in each hidden section
Each overflow label SHALL count all tasks hidden by that label. It SHALL append nonzero processing and pending counts, in that order, in parentheses. Completed tasks SHALL contribute only to the total. Deleted tasks and completions that no longer appear in the panel SHALL NOT contribute to any count.

#### Scenario: Hidden tasks have mixed statuses
- **WHEN** one label hides one task in progress, two pending tasks and two completed tasks
- **THEN** the English label shows `+5 more (1 processing, 2 pending)`.

#### Scenario: Omit zero counts
- **WHEN** the earlier section hides three completed tasks and the later section hides two pending tasks
- **THEN** the English labels show `… 3 earlier` and `… 2 later (2 pending)`.

### Requirement: Toggle one overflow section in fullscreen
In fullscreen the panel SHALL allow a plain left click on an overflow label to reveal its tasks. It SHALL place a Hide control at the start of the section. Clicking Hide SHALL fold only that section. Each control SHALL use its displayed columns, including the prefix and any truncation marker. Opening a section SHALL NOT change tasks or Pi's global tool expansion setting.

#### Scenario: Open and close separate sections
- **WHEN** the user opens both the earlier and later sections and clicks Hide above the later tasks
- **THEN** only the later tasks fold back. The earlier tasks stay visible.

#### Scenario: Reveal a combined section
- **WHEN** one label covers tasks on both sides of a visible task, or additional active tasks and the rest of the list
- **THEN** opening it makes every represented task reachable once in panel order. Hiding it restores the compact view.

#### Scenario: Respect terminal mode and unrelated input
- **WHEN** the terminal is in regular mode
- **THEN** counts still appear without click affordances. In fullscreen, task clicks, clicks beyond the displayed controls, modified clicks, non-left buttons and drags pass through.

#### Scenario: Return to the compact layout
- **WHEN** the panel closes, Pi expands all tools, or a section disappears as tasks change
- **THEN** the affected sections return folded the next time their overflow labels appear.

### Requirement: Scroll an expanded section that does not fit
In fullscreen, an expanded section that cannot fit SHALL keep Hide and its current range visible above the revealed tasks. The mouse wheel over the section's task rows SHALL scroll only that section. The range SHALL stay within the current task count after resizing or task changes.

#### Scenario: Reach the last task and return
- **WHEN** the section shows `Hide 16   ↕ 1–4/16` and the user scrolls down over its tasks
- **THEN** the user can reach `13–16/16`, scroll back to the first four tasks, and click Hide without changing the board.

#### Scenario: Use a large wheel step or change the editor height
- **WHEN** the configured wheel step is larger than the visible section, or a multiline draft changes the space above the editor
- **THEN** a wheel event advances by at most one visible page, and the user can still reach the final task and the Hide control.

#### Scenario: Pass the wheel through elsewhere
- **WHEN** the pointer is outside a scrollable section's tasks, or all tasks in that section fit
- **THEN** the panel leaves the wheel event to Pi.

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
- **THEN** Each span SHALL cover the terminal columns from its first displayed glyph through its last, including any truncation marker. A click to the right of either span SHALL NOT toggle the panel or be consumed by the TODO widget. Modified clicks, other buttons, drags and blank spacer rows SHALL retain their existing behavior. Wheel events SHALL pass through except over the task rows of a scrollable section.
