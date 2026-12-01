# Proposal: thirty-loop-checkpoints

## Why

Loop checkpoints fire every 10 ordinary main loops, but per-item periodic eligibility only begins after 30 loops (or 30 minutes of accrued work), so most early checkpoints find no periodic demand and spend model/fork overhead on empty checks. In practice the independent 30-minute work-time trigger dominates real review timing, so the dense loop cadence mostly buys earlier concurrency reviews at a high cost in noise and overhead. Widening the cadence to 30 loops cuts checkpoint frequency to a third, aligns the checkpoint rhythm with the per-item loop horizon, and costs little real review latency.

## What Changes

- **BREAKING** (behavioral): Loop checkpoints move from positive multiples of **ten** to positive multiples of **thirty** ordinary main loops counted from the branch origin (`CHECK_INTERVAL` 10 → 30). Attachment-time ("0") checks, the no-reset-on-resume rule, and the independent work-time deadline trigger are unchanged.
- The post-failure loop backoff ("a later check after ten ordinary loops") follows the same shared constant to **thirty** ordinary loops, keeping one constant and one mental model: cooldown of roughly one checkpoint cycle. The sixty-second accrued-work backoff is unchanged. (Decision flagged for review; the alternative of decoupling backoff into its own constant staying at 10 loops was considered and rejected as needless complexity, since a 10-loop backoff is already implicitly satisfied by any 30-loop-spaced checkpoint.)
- Concurrency reviews for newly activated parallel work can now wait up to ~30 loops for their first checkpoint (previously ~10). This is the accepted tradeoff of the change.
- Spec scenarios that hard-code the ten-loop cadence (resume-at-467 expecting checkpoint 470, the activation-batching illustration, the failure backoff) are renumbered to the thirty-loop cadence. Scenario names are stable identities in OpenSpec deltas, so bodies are renumbered in place; the accumulation scenarios (missed windows at loops 10/20) are cadence-independent and stay unchanged.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `forked-todo-maintenance`: The requirement "Check on attachment, absolute loop checkpoints and independent work deadlines" changes its cadence from multiples of ten to multiples of thirty; the failure-backoff scenario in "Finish retries before parent writeback or final failure reporting" changes its loop threshold accordingly.

## Impact

- `audit/history.ts`: `CHECK_INTERVAL` constant (the single source for both checkpoint cadence and loop backoff).
- `audit/extension.ts`: consumes the constant via `nextCheckpoint`, backoff and opportunity logic — no structural change expected beyond the constant's value.
- Tests: `audit/maintenance.test.ts`, `audit/replay.test.ts`, `audit/extension.test.ts` encode the ten-loop cadence with literal loop numbers and need renumbering plus any updated expectations (e.g. checkpoint 470 → 480).
- `openspec/specs/forked-todo-maintenance/spec.md`: cadence requirement text and cadence-dependent scenarios.
- No user-facing configuration is added; the cadence remains a built-in constant.
