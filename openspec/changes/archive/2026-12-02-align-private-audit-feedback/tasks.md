## 1. Shared-library prerequisite

- [x] 1.1 Record the validated artifact from [`pi-extension-utils:share-private-inquiry-feedback`](https://github.com/xz-dev/pi-extension-utils/blob/main/openspec/changes/archive/2026-12-02-share-private-inquiry-feedback/tasks.md), plus its matching watchdog runtime pin if required. Verify the shared APIs are present in clean installed assets and work on the supported Pi host. If unavailable, report this leg as blocked; do not duplicate the shared implementation here.
Verified pins: `xz-dev/pi-extension-utils#7c8ff2e2184d51c556815394549d433754d10eba` and `nicobailon/pi-subagents#312082429bda07714fe0fe7729fe8d4935de4c5a`.

- [x] 1.2 Update TODO's package and lockfile pins and shipped metadata as needed. Verify a clean dependency/packaged install loads the shared entry and still registers only TODO's existing public surface.

## 2. Wire the TODO audit adapter

- [x] 2.1 Use the shared safe rejection reason and correction builder with TODO's existing decision validator and result schema. Verify with private-child tests that a text-only answer, mixed batch, wrong destination, and invalid item/field produce distinct actionable corrections without effects or echoes of arbitrary payloads.
- [x] 2.2 Connect owned audit progress to a separate below-editor row and supported RPC plain status; remove intermediate warning notifications. Verify actual correction and whole-attempt counters, elapsed continuity, helper/native-retry accounting, clipping, and cleanup on result, cancellation, and session replacement. Confirm the existing board widget is untouched and a failing renderer does not affect the inquiry.
- [x] 2.3 Route current terminal inquiry failure through the shared formatter, preserving TODO's distinct post-handoff handling. Verify one final warning for exhausted answers, setup failure, and execution failure; verify final-child-only evidence, a two-row preview with full path, and no terminal warning on recovery, cancellation, or stale completion.

## 3. Regression verification

- [x] 3.1 Exercise the existing same-child and whole-attempt limits, the four-call allowance across child replacements, writeback and receipt isolation, cooldown, and late-event fences through the public audit integration tests; run `npm test` and the repository's TypeScript check.
- [x] 3.2 Smoke-test TODO standalone and co-installed with the two watchdogs: each owns its own progress/cleanup, TODO does not wake the main agent on failure or progress, and cancellation of one operation does not affect the others. Treat migration of the other consumers as separate repository work per `design.md`, not as completion of this task or as edits authorized by this change.

Verification: 410 tests and TypeScript check on the final `master` baseline; standalone packed RPC registration on Pi 1.5.2; on stock Pi 1.7.0 with all four packed consumers, TODO and Reflect streamed concurrently, cancelling TODO cleared only its progress key and changed no board state, and Reflect still made its one authorized handoff.
