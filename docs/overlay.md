# Todo panel and `/todos`

The `pi-audit-todo` panel shows current work above the editor. Use `/todos` to see the full list, including older completions.

## When the overlay exists

The widget is mounted above the Pi editor under the key `rpiv-todos`.

| Stage | Condition |
| --- | --- |
| Created | At the first session start that has a UI. A headless session never creates it. |
| Registered | Only while at least one overlay-visible task exists. The widget unregisters itself when the list empties, and re-registers when a task reappears. |
| Bound | Only the foreground session's overlay is refreshed. A detached or child session has its own task state and never rebinds or repaints the foreground panel. |
| Disposed | On the foreground session's shutdown. A child session shutting down leaves the overlay alone. |

Set [`maxWidgetLines`](./configuration.md#maxwidgetlines) to `0` to turn the
overlay off. It then draws nothing, while the `todo` tool and `/todos` keep
working.

Task state is partitioned by session id, so parallel sessions cannot read or
overwrite each other's lists. On session start, compaction and session-tree
changes, the list is rebuilt from the selected branch's saved changes and
legacy snapshots. See [tool-schema.md](./tool-schema.md#persistence).

## Anatomy of a row

```
● Todos (2/5)
├─ ◐ Create DemoTodoRepository (creating the repository)
├─ ✓ Create DemoTodo domain entity
├─ ✓ Create IDemoTodoRepository interface
├─ ○ Register DI bindings
└─ ○ Add integration tests
```

- **Heading** — `● Todos (done/total)` in the accent color while any task is
  `pending` or `in_progress`; `○ Todos (done/total)` dimmed once everything is
  completed.
- **Glyphs** — `○` pending, `◐` in progress, `✓` completed. Completed tasks
  appear dimmed and struck through. Deleted tasks do not appear.
- **activeForm** — appended dim in parentheses, only while the task is
  `in_progress`.
- **Dependencies** — appended as `⛓ #1,#2` when the task has a `blockedBy` set.
- **`#id` prefix** — shown on every row only when at least one visible task
  carries a `blockedBy`. Without a `⛓ #N` anywhere, the per-row ids have nothing
  to point at, so they are omitted.
- **Prefixes** — `├─` on each row, `└─` on the last one. A blank spacer line is
  always appended below the panel so it is not flush against the input box.

Rows longer than the terminal width are truncated with `…`.

## Overflow

In fullscreen, click `▸ … 2 later (1 pending)` to reveal those two tasks.
Click `▾ Hide 2` **above** them to fold them back. If there is also an
`earlier` section, it stays as you left it. Clicking a task does nothing.

When a section is too tall, the **Hide** row stays at the top and shows a
range, such as `↕ 1–4/16`. Move the pointer over the revealed tasks and
scroll to see the rest. Scroll outside that section to move the conversation.

The first number counts every hidden task in that section. Parentheses show
only unfinished work, for example `+5 more (1 processing, 2 pending)` when
the other two tasks are complete. Zero counts and empty parentheses disappear.

The compact panel uses up to `maxWidgetLines` rows (default `12`), including
the heading and overflow labels. With enough space, eleven tasks fit without
a label. With 12 pending tasks, the panel shows the first 10 and a label for
the last two. Short screens and multiline input can reduce the visible rows.
Tasks in progress normally appear first. If there are too many, one `+N more`
label covers the remaining active tasks and all other hidden rows.

When the remaining tasks still overflow what is left of the budget, the
overlay renders a focused window over them instead of the whole list:

1. the window anchors at the first unfinished task in display order;
2. if fewer tasks remain after that anchor than fit, the window backfills from
   earlier tasks so it stays full;
3. each hidden side spends one budget row on a marker — `… N earlier` above,
   `… N later` below;
4. when every task is completed, the final window is shown.

When only two rows remain, one `+N more` label can cover both sides.
Expanding it restores the original order. With `maxWidgetLines: 3`, the panel
skips the active strip to leave room for one task and the label.

In regular terminals, the counts still appear but the arrows do not. Use
Pi's tool-output expansion shortcut (`ctrl+o` by default) to show all panel
tasks. Closing the panel or toggling global expansion resets the sections.
See [configuration](./configuration.md#maxwidgetlines) for the row limit.

## Completed tasks fading out

A completed task stays on screen until it has been displaced by 3 newer
completions — the overlay keeps only the 3 most recently finished rows (by a
monotonic `completedSeq` stamped when the task is completed, persisted inside
the task snapshot so recency survives reload and compaction replay). Fading is
immediate and deterministic: no agent-turn boundary is involved, and the
heading's `(done/total)` counts exclude faded rows. Tasks completed before
this feature existed carry no stamp and rank oldest, ordered among themselves
by id.

## Collapsing

Press `ctrl+shift+t` to collapse the panel to the heading plus an expand hint,
and again to expand it. In Pi fullscreen mode, a plain left click within the
visible heading also toggles the panel. While collapsed, a click within the
visible hint expands it. The empty space to the right of either does not
toggle the panel or consume the click. The fullscreen hint shows both the
mouse action and any configured shortcut, for example
`└─ Click to expand or press ctrl+shift+t`.

Rebind or disable the shortcut with the `collapseKey` option; see
[configuration.md](./configuration.md#collapsekey). With `collapseKey: "off"`,
fullscreen still offers `Click to expand`. In regular terminal mode or on a
host without mouse dispatch, the same row shows only the keyboard shortcut or,
if disabled, a static `collapsed` label.

Task clicks, blank spacer rows, modified clicks and drags keep their existing
behavior. Only oversized expanded sections capture the wheel over their tasks.

## `/todos`

`/todos` prints the whole list grouped by status, independent of the overlay's
row budget and auto-hiding:

```
2/7 completed · 1 in progress · 4 pending
── Pending ──
  ○ #4 Register DI bindings
  ○ #5 Add integration tests    ⛓ #4
  ○ #6 Wire up the HTTP endpoint
  ○ #7 Update the API docs
── In Progress ──
  ◐ #3 Create DemoTodoRepository (creating the repository)
── Completed ──
  ✓ #1 Create DemoTodo domain entity
  ✓ #2 Create IDemoTodoRepository interface
```

The header omits any count that is zero. Sections appear only when they have
tasks. Tombstoned tasks are never listed.

- With no tasks: `No todos yet. Ask the agent to add some!`
- In a non-interactive session: `/todos requires interactive mode`

## Localization

The overlay heading, the `… N earlier` / `… N later` overflow markers, the
collapse hint, the `/todos`
section headers, and the status words all localize through
[`@juicesharp/rpiv-i18n`](https://www.npmjs.com/package/@juicesharp/rpiv-i18n)
when that package is installed. Bundled locales: `de`, `en`, `es`, `fr`, `pt`,
`pt-BR`, `ru`, `uk`, `zh`.

LLM-facing output — the tool response envelope, reducer error messages, and the
schema descriptions — stays English by design.

The SDK is a soft optional peer, loaded through a dynamic import at module init.
When it is absent, every call site returns its inline English literal and the
extension stays online: no warning, no crash. Install it at any time with
`pi install npm:@juicesharp/rpiv-i18n` and restart the session. To add or
override a translation, drop a `locales/<code>.json` file mirroring `en.json` —
see the `@juicesharp/rpiv-i18n` README's "Contributing translations" section.
