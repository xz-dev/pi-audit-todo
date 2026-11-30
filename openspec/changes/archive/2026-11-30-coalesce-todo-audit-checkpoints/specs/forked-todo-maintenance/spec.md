## MODIFIED Requirements

### Requirement: Review new active items at settled loop boundaries
The plugin SHALL detect new `in_progress` identities on the selected branch from settled ordinary main loops and accumulate a reason to review concurrent work, rather than initiate one review per activation. At a check, a concurrency question SHALL cover the entire current active set once if it still has at least two members and a still-applicable new activation. It MUST NOT impose a maximum number of active tasks, revive transient activations or ask solely because a count remains high.

#### Scenario: Two new activations in a single loop
- **WHEN** one task stays active and two more enter `in_progress` in the same completed loop and remain active at the check
- **THEN** one inquiry requests one decision for each of the three IDs; it does not ask the same question twice.

#### Scenario: Threshold is inclusive and based on identities
- **WHEN** the set grows from one to two, or one member of an already reviewed pair is replaced by a new ID before the check
- **THEN** the current pair qualifies even though the latter change does not increase the active count.

#### Scenario: Transient activity and restored boards
- **WHEN** an activation disappears before the check, the final count is below two, or a covered active set is restored unchanged
- **THEN** that event alone causes no concurrency inquiry; independent periodic demand is still considered.

### Requirement: Review every due item or account for keeping it
The plugin SHALL retain each item's independent age since creation, last real change, or newer accepted review. Periodic eligibility begins strictly after 30 ordinary completed main loops **or** strictly after 30 minutes of accrued ordinary work. Eligibility is not itself a separate model call. The plugin SHALL require evidence for a real board change. A specific reason suffices for KEEP on a non-active item. An active KEEP, whether periodic or for concurrency, SHALL identify ongoing work and cite an original record for that item in its current active period, newer than its last accepted review's evidence cutoff if present. A KEEP advances the accepted baseline, not the mutation date. An `unverified` decision SHALL record that the question was asked, without accepting a review, renewing its evidence cutoff, changing the board or authorizing a status change. An empty board creates no review obligation.

#### Scenario: Exact boundaries and independence
- **WHEN** A reaches exactly 30 loops and exactly 30 minutes since its baseline
- **THEN** it is not due; at 31 loops it is eligible for collection, and time strictly over 30 minutes can independently cause a check. Listing tasks, an identical write or an edit to B does not refresh A.

#### Scenario: Every status is included, terminal revisions are settled once
- **WHEN** pending, in-progress, completed and deleted items are overdue
- **THEN** the batch accounts for each; an accepted unchanged terminal revision stays settled, and a real change opens a new window.

#### Scenario: Reason instead of meaningless edits
- **WHEN** a pending item still depends on an unfinished prerequisite already accurately recorded
- **THEN** an accepted review identifies the item, prerequisite and reason for keeping it unchanged; its mutation date stays intact and the next check does not resubmit it.

#### Scenario: Empty board
- **WHEN** a new session starts with no items and the user only asks a question
- **THEN** the initial check neither forces a TODO operation nor starts a private inquiry.

#### Scenario: A second reason is not a second observation
- **WHEN** an active item has only evidence from before its last accepted review, a previous audit receipt or work on a different task
- **THEN** that evidence cannot justify KEEP or a board change. After an `unverified` result, an unchanged question is suppressed across later checks and reload; the accepted baseline does not move.

#### Scenario: Long-running work does not exhaust a keep budget
- **WHEN** successive reviews each cite a new observation of the same still-running job for the item, without a task edit
- **THEN** each review can accept the active KEEP, including after reload, regardless of prior keeps; no artificial task mutation or rewording is required.

## ADDED Requirements

### Requirement: Check on attachment, absolute loop checkpoints and independent work deadlines
The owning session SHALL check its selected branch immediately on startup or resume (the initial or “0” check), then on positive multiples of ten ordinary main loops counted from that branch's origin. It SHALL NOT reset the branch count on resume, dispatch historical checkpoints or round a recent activation backward to a past checkpoint. A first ordinary-work deadline crossing SHALL check without a main loop. Manual checks and these independent triggers SHALL use the same eligibility, pending work and reservations. A check with no eligible demand SHALL start no inquiry. Model availability, a closed replayable parent prefix and owner authority are still required to dispatch.

#### Scenario: Activity at loops 18, 19 and 20
- **WHEN** three tasks start across loops 18, 19 and 20 with no independent trigger and are still active at the end of loop 20
- **THEN** the loop-20 check includes the final loop's changes and sends one group question; there were no per-activation calls at 18 or 19.

#### Scenario: Resume at 467, including repeated attachment
- **WHEN** the owner attaches to a branch at 467 completed ordinary loops
- **THEN** it checks immediately, recovers outstanding demand once, and the next loop checkpoint is 470, not 477. Reattaching at 467 or starting at an exact multiple must not duplicate an unchanged question.

#### Scenario: Child work while the foreground is waiting
- **WHEN** the branch stays at loop 467 and ordinary child work takes an item past its 30-minute work limit for the first time
- **THEN** the time trigger can dispatch it together with other accumulated demand at a safe anchor without waiting for 470. Idle time, private review time and cooldown expiry alone do not constitute new evidence about an unverified item.

### Requirement: Accumulate one unsplit question per dispatch
The owner SHALL accumulate outstanding demand across trigger sources and missed opportunities on its current branch. At the first permitted dispatch it SHALL reconcile against the live board and submit the union of all still-applicable pending and newly eligible items in **one** private inquiry, with one result requested per ID. It SHALL NOT queue historical invocation snapshots, divide that union into count-limited calls, or run two logical inquiries at once. A valid decision SHALL produce at most one parent receipt reporting actual item-level outcomes. Bounded corrective answers and whole attempts of the same logical inquiry are not independent batches.

#### Scenario: Missed windows accumulate items, not jobs
- **WHEN** #2 and #3 qualify at loop 10, #4 qualifies at 20, and a usable parent prefix first becomes available at 27
- **THEN** exactly one inquiry asks for `{2,3,4}` at 27, without waiting for 30. An ID needed both for concurrency and for periodic maintenance occurs once.

#### Scenario: More than two legacy batches
- **WHEN** 37 distinct items are waiting at dispatch and the first answer is valid
- **THEN** one private initial prompt requests all 37, not 16+16+5 calls, with at most one board receipt. An inability to fit the full question is a visible failure, not permission to omit items or secretly split it.

#### Scenario: New demand during a successful inquiry
- **WHEN** an inquiry for A and B is running and C and D become eligible
- **THEN** its anchor and question remain frozen, and no second inquiry starts. After a valid result for A and B, the next permitted dispatch covers both C and D without re-asking A and B solely because C and D arrived.

#### Scenario: New demand during repeated failure
- **WHEN** the admitted inquiry for A and B exhausts its bounded recovery before handing off a decision, and C and D accrue before the next permitted admission
- **THEN** no result from the failed inquiry is applied. At retry eligibility, there is one new inquiry for all still-applicable members of `{A,B,C,D}`, not a retry queue for `{A,B}` plus a second call for `{C,D}`. Failure of the combined inquiry repeats the same accumulation rule without a hot retry loop.

#### Scenario: Demand becomes stale or loses authority
- **WHEN** an item changes revision or a concurrency reason disappears before dispatch, or the owner cancels, changes branch, clears the board or receives new human input while a review is in flight
- **THEN** no stale request gains writeback or publication authority. Reconcile remaining demand from the authorized current branch; do not drain a cancelled queue into it. An independently due terminal revision is not dropped just because it stopped being active.

### Requirement: Suppress unchanged unverified questions, not new evidence
An `unverified` outcome SHALL suppress repeat dispatch and publication for the same item revision, question scope and candidate original evidence window, across timers, checkpoints, manual checks and resume. Its own receipt, a new retry number, an elapsed interval, a tool-only wait and a replayed anchor SHALL NOT reopen that question. A new candidate original observation, a relevant board revision change or a materially different active group SHALL permit reconsideration at an eligible check, without treating that change alone as proof. A sibling's `unverified` result SHALL NOT suppress an independent verified operation or KEEP.

#### Scenario: Long wait on #31 with a separate due #39
- **WHEN** #31 was reported unverified and the working clock advances through repeated retry intervals with no new candidate evidence, including across resume
- **THEN** there is no further inquiry or receipt for that unchanged question. If #39 is independently due it can be reviewed without re-asking #31; if fresh original progress for #31 then becomes available it can be included at the next check.

### Requirement: Identify rejected fields in correction feedback
For each actual re-ask, the bounded human warning and the correction sent to the child SHALL identify the failed rule and item/field when known, rather than listing all validation rules. Identifiers shown to the operator SHALL be bounded and terminal-safe. Do not expose the private transcript, relax validation, or publish an invalid answer as a board result.

#### Scenario: A bad evidence label is not a missing task
- **WHEN** a proposed update for #31 cites a source outside the allowed original records, or the response instead omits requested #39
- **THEN** the first correction identifies `#31.sources` and the invalid reference; the second identifies missing `#39`. The same-child answer budget and the separate final-failure notice are preserved.
