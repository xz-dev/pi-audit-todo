## Context

`settle` in `audit/extension.ts` collects every reportable result in one list. Pi includes `pi.sendMessage()` in model context even when `triggerTurn: false` prevents a new turn. Changing `display` would hide the message from the operator, not from the model. See `proposal.md` for the skip-only example.

## Goals / Non-Goals

**Goals:** Make the delivery decision where the owner knows what happened. Keep a mixed review readable without sending the same outcome twice.

**Non-Goals:** No new reviewer result kind, prompt change, durable notification log, configuration switch or change to the inquiry schedule. Do not filter old session messages or alter how the board is committed.

## Decisions

### Classify by outcome, not by wording

Use separate lists for operator notices and agent receipt lines in `settle`. Populate them at the existing decision branches, not by matching rendered strings or dropping a whole batch. See `specs/forked-todo-maintenance/spec.md` for the routing contract. Two distinctions matter:

- A newer review covering the same evidence is an internal race. A reviewer returning `unverified` can be flagging a missing fact or a task that only the main agent can split. Keep the latter in the receipt even though both cases currently print `unverified`.
- If the board revision no longer matches, the operation is rejected or the update has no effect, the audit made no change. An exception during `commitTodo` does not establish whether the snapshot persisted. Keep the warning to check the board in the receipt. A later failure to save review metadata is a separate operator warning; it does not undo a successful board write.

### Deliver operator notices independently

Group the diagnostic lines into one transient `ctx.ui.notify()` call on the owning session, using `info` for routine notices and `warning` if a checkpoint failed. Make the warning understandable on its own, without referring to changes “listed above.” Use the existing guarded notification pattern so a missing or throwing UI cannot interrupt receipt delivery. Do not persist the notice as a session message or fall back to `pi.sendMessage()`. A durable transcript entry would add storage and replay behavior that a transient notice does not need.

### Build a receipt only when agent-facing lines remain

Keep the existing visible, non-triggering `pi-audit-todo` message for those lines only. Do not emit a header or footer by itself. Leave job identity and omission evidence deduplication intact, including `details.omissionSources`; do not attach diagnostic text to the message. Keep accepted KEEP reasons in review records and preserve observation tracking, even when there is no receipt.

## Risks / Trade-offs

- Transient notices disappear on resume and can be missed without a UI. → Accept that trade-off for diagnostics only; retain uncertain writes and findings that need the agent.
- Mixed reviews can hide a real correction or repeat diagnostics. → Check the notification and the actual outgoing receipt separately, alongside persisted board state and replay.

## Migration Plan

Apply the routing only to newly settled reviews. Existing receipts and board records need no rewrite. Reverting the delivery change restores the prior behavior for future reviews without replaying missed notices.
