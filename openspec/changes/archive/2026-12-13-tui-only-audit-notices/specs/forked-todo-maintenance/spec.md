## MODIFIED Requirements

### Requirement: Guard authoritative writeback and publish actual outcomes
Only the owning parent plugin SHALL apply a validated decision through the real parent TODO board. Before mutation it SHALL check session/branch, target and related revisions, scope, and TODO operation invariants. It SHALL avoid overwriting newer conflicting changes, reject late or duplicate result authority, and keep failed or unverified operations distinct from committed changes.

The owner SHALL record each accepted KEEP reason with its branch-local review for the corresponding item revision, not in a message to the main agent. A successful review containing only accepted keeps and no applicable omission SHALL produce no receipt, visible or hidden. Stored KEEP reasons SHALL NOT become original evidence or require rewriting historical reviews or receipts.

For manual and automatic reviews, the owner SHALL route each outcome independently:

- The TUI alone SHALL report skips caused by a newer board, active group or dependency revision, evidence already covered by a newer review, rejected or ineffective operations known to have made no change, and failures to record a review checkpoint. A checkpoint failure SHALL remain visible to the operator even if every decision was KEEP.
- For actual changes, reviewer findings of insufficient evidence or a needed split, writes whose effect is uncertain, or an applicable omission reminder, the owner SHALL send one concise, visible, plugin-attributed receipt to the original agent's context. It SHALL include only these outcomes, without repeating them in the TUI-only notice.
- With no agent-facing outcomes, the owner SHALL send no context message, including hidden messages, standalone headings or disclaimers. An unavailable or failing UI SHALL NOT cause fallback to model context, suppress an independent agent receipt, change the board or restart the review.

Delivery SHALL NOT request another main turn, claim user authorization, or instruct the main agent to perform operations already applied. Routing SHALL NOT change review eligibility, evidence, deduplication or replay of historical messages.

#### Scenario: Live board, replay and context agree
- **WHEN** a validated update changes task #7 to pending and adds dependency #4 while #9 is kept for a stated reason
- **THEN** the main `/todos`, later `todo list` and reloaded main branch show the same real update. The original agent receives the changed fields for #7, not #9's keep or the child's transcript. The branch records #9's accepted review and reason.

#### Scenario: Two reviews race or the branch changes
- **WHEN** two reflections refer to the same revision, and one commits a change before the other returns, or the owner moves to another branch
- **THEN** no stale write overwrites the new state, no duplicate success is claimed, and no old result is delivered to a different branch or session.

#### Scenario: A partial operation set or unavailable writer
- **WHEN** one operation succeeds and a later operation fails validation, or no supported parent writer is available
- **THEN** only verified successes are described as changes; rejected or unavailable operations are not marked done or counted as accepted review of those items. The main session remains usable.
- **AND** a confirmed rejection appears only in the TUI, but if the write may have persisted, the agent receives a warning to check the board before retrying.

#### Scenario: All eight decisions are accepted keeps
- **WHEN** the single review of eight overdue items accepts eight KEEP decisions and records them successfully
- **THEN** all eight reasons and accepted baselines are recorded internally, without a board mutation, context message or visible receipt
- **AND** replay preserves the baselines and any active evidence cutoffs, accepts older reviews without reasons and does not resend old receipts.

#### Scenario: Mixed maintenance and other findings
- **WHEN** #9 is returned from `in_progress` to `pending` with an updated description, #10 and #11 are kept, and #18 is skipped because its dependency changed
- **THEN** one receipt reports #9's actual changes only, both KEEP reasons remain internal, and the TUI separately explains the skip for #18.

#### Scenario: Only stale results for parallel tasks
- **WHEN** a manual or automatic review skips #18 and #21 because newer board information supersedes the review
- **THEN** the TUI identifies both skipped items and why, and the agent receives no audit message now or on resume.

#### Scenario: No change or newer review coverage
- **WHEN** one proposed update has no effect and another item's evidence is already covered by a newer review
- **THEN** both explanations appear only in the TUI, without a new agent receipt or a claimed board change.

#### Scenario: Checkpoint failure without a board change
- **WHEN** all decisions are KEEP but the review checkpoint cannot be saved
- **THEN** the operator sees a warning about the checkpoint, without a context message or disclosure of KEEP reasons.

#### Scenario: Unverified work still needs attention
- **WHEN** a review identifies active and deferred parts of #5 that need separate tasks, lacks evidence for #6 and skips stale #7
- **THEN** the visible agent receipt identifies both parts of #5 and the uncertainty about #6; only the TUI notice mentions the skip for #7.

#### Scenario: Omission reminder survives unavailable notifications
- **WHEN** a current review has a valid omission reminder and a TUI-only diagnostic, but the UI is absent or fails to display the notice
- **THEN** the agent receives the reminder once without the diagnostic, no new turn starts, and resuming with the same evidence does not repeat it.
