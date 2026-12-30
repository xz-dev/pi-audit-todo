# pi-audit-todo

**See what Pi is working on and what’s left when you come back.**

A live checklist stays above the editor, even when you resume a session. Background reviews flag stale tasks and can catch missed steps. If the list is empty after a bug fix, Pi can get a reminder to run the tests you requested.

## Install

Use Node.js 22.19 or newer. Disable `rpiv-todo`, `pi-jev-todo-audit`, or any other `todo` provider before installing.

```sh
pi install git:github.com/xz-dev/pi-audit-todo
```

Restart [Pi](https://github.com/earendil-works/pi).

## Try it

> Fix the login bug and run the regression tests. Track both steps.

Use `/todos` for the full list. In fullscreen, click a hidden count to reveal those tasks. Scroll over them if needed, then click **Hide** above them. `Ctrl+Shift+T` toggles the whole panel.

Reviews use your session model and context, so they can cost extra. They can update task status or wake Pi to follow up. For the checklist alone, start Pi with `PI_AUDIT_TODO_DISABLE=1`.

[Preview](docs/cover.png) · [Panel controls](docs/overlay.md) · [Settings](docs/configuration.md) · [Background reviews](docs/reviews.md) · [Tool reference](docs/tool-schema.md)

## License

[AGPL-3.0-only](LICENSE). Based on [rpiv-todo](https://github.com/juicesharp/rpiv-mono). Code contributed before `6ace50d` retains its [MIT notices](LICENSE-MIT).
