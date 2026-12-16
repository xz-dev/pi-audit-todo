## MODIFIED Requirements

### Requirement: Review every due item or account for keeping it
The plugin SHALL retain each item's independent age since creation, last real change, or newer accepted review. Periodic eligibility begins strictly after 30 ordinary completed main loops **or** strictly after 30 minutes of accrued ordinary work. Crossing an item's threshold SHALL NOT itself schedule a check or start a model call. The plugin SHALL require evidence for a real board change. A specific reason suffices for KEEP on a non-active item.

#### Scenario: Exact boundaries and independence
- **WHEN** A reaches exactly 30 loops and exactly 30 minutes since its baseline
- **THEN** it is not due. After either threshold is exceeded it is eligible for the next collection, not an immediate per-item inquiry. Listing tasks, an identical write or an edit to B does not refresh A.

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

#### Scenario: Requirement statement continued
- **WHEN** the conditions already stated for this requirement hold
- **THEN** An active KEEP, whether periodic or for concurrency, SHALL identify ongoing work and cite an original record for that item in its current active period, newer than its last accepted review's evidence cutoff if present. A KEEP advances the accepted baseline, not the mutation date. An `unverified` decision SHALL record that the question was asked, without accepting a review, renewing its evidence cutoff, changing the board or authorizing a status change. A board with no items creates no **item-level** review obligation; a due empty-board omission check does not need an item ID.

### Requirement: Accumulate ordinary working time without self-triggering
The time condition SHALL use the union of observed ordinary work intervals of the main session and its participating child sessions. Simultaneous activity counts once. The plugin SHALL exclude idle, downtime and its own private inquiry activity. A time limit exceeded during ordinary work SHALL be detectable without waiting for a 31st loop; private child turns SHALL NOT count toward the loop limit.

#### Scenario: Parallel work is not multiplied
- **WHEN** main and an ordinary child work concurrently for 20 minutes, then both remain idle for an hour, then only the child works another 11 minutes
- **THEN** an unchanged item has accumulated 31 minutes, not 51 or 91, and is due even if main completed fewer than 31 loops.

#### Scenario: Private work is not an activity source
- **WHEN** only TODO review forks are running, or the process was closed and then reopened after an hour
- **THEN** neither interval contributes ordinary working time or ordinary main loops, and neither independently causes another review.

#### Scenario: Requirement statement continued
- **WHEN** the conditions already stated for this requirement hold
- **THEN** Reload, compaction and branch navigation SHALL respect current-branch baselines and MUST NOT invent work during observation gaps.

### Requirement: Default guidance distinguishes active work from unfinished work
The built-in `todo` guidance SHALL reserve `in_progress` for work actually underway on the named task, including work by an identifiable ordinary worker or running job. It SHALL distinguish investigating a blocker from waiting for it. It SHALL direct the main agent to move wholly paused work to `pending`, to record an existing prerequisite with `blockedBy` or otherwise describe the resumption condition, and to split independently actionable work from deferred work when an item mixes both.

#### Scenario: Same failing test, different task states
- **WHEN** a test fails and the agent is investigating the failure on this task
- **THEN** the default guidance directs the agent to keep the task `in_progress`, not mark it completed
- **WHEN** that investigation stops until a maintainer supplies a fixture, with no other work underway on the item
- **THEN** the guidance directs the agent to set it to `pending` and record the fixture as the resumption condition, without inventing a dependency ID.

#### Scenario: Part of the work can continue
- **WHEN** the agent is implementing the parser but the independently deliverable integration work must wait for tracked task #4
- **THEN** the default guidance directs the main agent to track the two parts separately, leave only the parser work `in_progress`, and record the integration work as `pending` with `blockedBy: [4]`
- **AND** neither the original scope nor the remaining obligation is silently dropped or declared complete.

#### Scenario: Requirement statement continued
- **WHEN** the conditions already stated for this requirement hold
- **THEN** Pausing or splitting SHALL NOT be represented as completion of unfinished scope. Configured guidance overrides SHALL retain their existing replacement semantics.

### Requirement: Retry a failed private audit without repeating its trigger
For each admitted maintenance or parallel review, the plugin SHALL allow one initial whole attempt and at most two immediate retries to obtain a private decision. Any returned or thrown inquiry failure before decision handoff SHALL qualify, without error-text or status-code matching.

#### Scenario: Recovery from unlike failures
- **WHEN** lazy runtime acquisition fails before a child exists, the next attempt's provider fails after native recovery, and the third attempt returns a valid decision
- **THEN** the same admitted job accepts that decision without waiting for a new main loop, timer or manual command
- **AND** only its successful child can supply the decision; no fourth attempt or terminal failure notice occurs.

#### Scenario: Cancellation between attempts
- **WHEN** `/cancel-todo-audit`, a new user input, owner shutdown or a branch change revokes the job while a failed attempt is draining
- **THEN** no replacement child or correction is started; a late answer, warning or receipt from the revoked job is not published.

#### Scenario: Requirement statement continued
- **WHEN** the conditions already stated for this requirement hold
- **THEN** Each retry SHALL start after cleanup of the preceding attempt, use the same job reservation, original anchor, selected model/thinking, target IDs and captured board/evidence scope, and use a fresh child and result file if setup reaches that point. Acceptance, cancellation or loss of job authority SHALL end retries. No attempt SHALL advance the ordinary work clock or loop count merely by running.

### Requirement: Correct invalid terminal answers in the same audit child
The plugin SHALL allow at most three ordinary terminal result answers per whole attempt, including the first. A normally completed answer that does not submit the designated result, a rejected tool batch, or a result that fails validation SHALL receive a concrete correction in the same child while budget and authority remain.

#### Scenario: A bad evidence label is not a missing task
- **WHEN** a proposed update for #31 cites a source outside the allowed original records, or the response instead omits requested #39
- **THEN** the first correction identifies `#31.sources` and the invalid reference when safe; the second identifies missing `#39`
- **AND** the same-child ordinary answer budget and separate final-failure notice are preserved.

#### Scenario: The child says “done” instead of calling write
- **WHEN** the child finishes the first answer with ordinary text and no result write
- **THEN** the same child is told that no result was submitted and is asked to write the complete result at the designated path; audit progress reflects the actual correction without emitting a warning
- **AND** a valid second answer ends the inquiry without opening a new child or publishing the text reply.

#### Scenario: A mixed batch and a wrong destination need different corrections
- **WHEN** a child requests a designated result write and a helper in one response, or requests a lone write to a different destination
- **THEN** no call in that batch executes, and the re-ask distinguishes the mixed batch from the wrong destination without quoting unintended paths or arguments.

#### Scenario: Wrong tool, then exhaustion
- **WHEN** all three ordinary terminal answers use a rejected tool batch or fail result validation
- **THEN** disallowed effects do not execute, only answers 1 and 2 can cause a same-child correction, and answer 3 fails this whole attempt
- **AND** if all three whole attempts fail this way there are at most nine ordinary terminal answers in three children, not a fourth child; this is not a cap on provider requests.

#### Scenario: Replacement does not replenish evidence calls
- **WHEN** the first child uses three of the review's four evidence calls before its provider fails
- **THEN** the replacement child can use at most one further evidence call, and can still submit a valid result with `write` after that call.

#### Scenario: No child response to correct
- **WHEN** the prompt settles without an assistant response of its own, or the provider returns an execution error after native recovery
- **THEN** the failure does not consume a format correction or validate an inherited reply; the current job uses the next whole attempt if available.

#### Scenario: One batch consumes the remaining calls
- **WHEN** an admitted evidence batch spends the last of four calls
- **THEN** the next request sees the batch evidence and a designated-result instruction, with only the result write available
- **AND** a missing or invalid result cannot update the task board.

#### Scenario: Requirement statement continued
- **WHEN** the conditions already stated for this requirement hold
- **THEN** The correction SHALL identify the specific rejected rule when known, a safe item or field identifier when relevant, and the next permitted action: use `write` alone to submit the complete result at the designated result file. Unknown details SHALL NOT be invented. Corrections SHALL NOT echo arbitrary arguments, malformed payloads, or private transcript excerpts, relax validation, or publish an invalid answer as a board result. The operator SHALL see an actual re-ask in the live audit status instead of a separate per-answer warning. Native provider recovery SHALL remain separate. Valid helper-only progress is not a terminal answer. The four evidence calls available to one logical TODO review SHALL be shared across its children and corrections, not replenished on a fresh fork. A designated result write alone SHALL remain available at zero and SHALL NOT spend a helper call. After the fourth evidence call without a submitted decision, the same child SHALL be explicitly prompted to finalize through the designated result file on its next model request. Up to five result-only rounds SHALL use a separate allowance from ordinary terminal answers and whole attempts. A valid decision SHALL end the window immediately; window exhaustion SHALL use the existing retry policy. Existing validator and board-commit rules SHALL remain in force.

### Requirement: Suppress unchanged unverified questions, not new evidence
An `unverified` outcome SHALL suppress repeat dispatch and publication for the same item revision, question scope and candidate original evidence window, across timers, checkpoints, manual checks and resume. Its own receipt, a new retry number, an elapsed interval, a tool-only wait and a replayed anchor SHALL NOT reopen that question.

#### Scenario: Long wait on #31 with a separate due #39
- **WHEN** #31 was reported unverified and the working clock advances through repeated retry intervals with no new candidate evidence, including across resume
- **THEN** there is no further inquiry or receipt for that unchanged question. If #39 is independently due it can be reviewed without re-asking #31; if fresh original progress for #31 then becomes available it can be included at the next check.

#### Scenario: Requirement statement continued
- **WHEN** the conditions already stated for this requirement hold
- **THEN** A new candidate original observation, a relevant board revision change or a materially different active group SHALL permit reconsideration at an eligible check, without treating that change alone as proof. A sibling's `unverified` result SHALL NOT suppress an independent verified operation or KEEP.

### Requirement: Finish retries before parent writeback or final failure reporting
The plugin SHALL hand off at most one accepted decision per job to the existing guarded writeback. A rejected, partial or unverified board operation, checkpoint, refresh or receipt failure after handoff SHALL NOT restart the inquiry. If all three whole attempts fail while the job is current, the plugin SHALL issue exactly one human-only terminal warning.

#### Scenario: Last failure has or lacks a retained session
- **WHEN** all attempts fail and the final attempt leaves a verified private session
- **THEN** the warning contains that child's path and final error, not the history of earlier errors; the review baseline remains unchanged
- **WHEN** the last attempt instead fails before a fork exists, even if an earlier attempt left a file
- **THEN** the warning identifies the final setup failure and reports no private session without borrowing the earlier path.

#### Scenario: Review becomes eligible later
- **WHEN** the last current attempt fails on a still-due revision
- **THEN** it is not retried on the next eligibility check while both backoff thresholds remain unmet; a later check after thirty ordinary loops or sixty seconds of accrued ordinary work can admit a new job.

#### Scenario: The board write succeeded but the receipt failed
- **WHEN** the parent has already applied a validated update and an error occurs delivering its receipt
- **THEN** it neither obtains another private decision nor repeats the update or claims a second success.

#### Scenario: Requirement statement continued
- **WHEN** the conditions already stated for this requirement hold
- **THEN** It SHALL identify the audit and final failure, include a bounded terminal-safe preview of the last error when present, and give the verified full absolute path to the last attempt's retained private JSONL or an explicit unavailable reason. It SHALL NOT substitute an earlier child or the parent, expose the transcript to the main model, mark a review accepted, or trigger a main turn. Due items SHALL remain subject to existing per-revision backoff, not immediate re-enqueue.

### Requirement: Show live progress for the owned private audit
A current admitted TODO audit SHALL present one live status row below the editor in TUI, and equivalent plain status text in RPC when supported. It SHALL label TODO audit, the actual active phase, elapsed time since logical admission, the current whole-attempt number and limit, and the separate terminal-answer number and limit when known.

#### Scenario: Answer correction and whole retry show different counters
- **WHEN** the first child rejects answer 1 and starts a correction, then the job advances to a fresh second child after the first attempt fails
- **THEN** the correction shows child 1 of 3 and answer 2 of 3; the replacement shows child 2 of 3 and starts at answer 1 of 3 when its first result request begins
- **AND** elapsed time does not reset, and neither transition emits a warning.

#### Scenario: No result attempt advances while tools or native recovery run
- **WHEN** the current child uses admitted evidence helpers or the host retries a provider request before a terminal response
- **THEN** progress does not advance the terminal-answer counter or claim a correction was sent
- **AND** tool display contains at most admitted tool names, never arguments, outputs, or private stream content.

#### Scenario: Narrow terminal and session replacement
- **WHEN** an active row is resized and the user switches sessions before another private event arrives
- **THEN** narrow rendering retains audit identity and phase before secondary detail, and the old row disappears without repainting or clearing the new session's UI
- **AND** an unsupported or throwing UI does not alter review authority, retries, or cleanup.

#### Scenario: Requirement statement continued
- **WHEN** the conditions already stated for this requirement hold
- **THEN** Phases SHALL distinguish preparing a child, waiting for the model, executing admitted evidence helpers, validating a result, and requesting a correction when those stages occur. Helper-only progress and native provider recovery SHALL NOT advance the terminal-answer counter. The row SHALL prioritize identity, phase, and both counters ahead of secondary detail at narrow widths. It SHALL NOT replace the TODO board, expose private content, affect work accounting, or add messages or model requests. The row SHALL clear when the audit settles or loses authority; late updates from that audit SHALL NOT repaint or clear a successor.

### Requirement: Classify and bound the terminal audit warning
After the last failed attempt of a still-current TODO audit, its single human-only terminal warning SHALL distinguish final invalid-result exhaustion, setup failure, and execution failure. It SHALL preview only the final nonblank error, sanitized and limited to two display rows including its label and an in-width ellipsis on truncation. Width SHALL use terminal display columns measured at emission, with an 80-column fallback, accounting for host padding.

#### Scenario: Final error is wider than the terminal
- **WHEN** the final error is multiline or contains wide characters and does not fit within two display rows
- **THEN** the one warning clips only the sanitized error preview and shows an ellipsis within the second row; the exact verified path remains copyable separately.

#### Scenario: Requirement statement continued
- **WHEN** the conditions already stated for this requirement hold
- **THEN** A separate evidence clause SHALL give the verified full absolute path to the final attempt's retained private JSONL or an explicit unavailable reason. The path SHALL NOT be clipped to the preview limit. The warning SHALL NOT expose private transcript excerpts or include the diagnostic in main-model context. Recovery, cancellation and loss of authority SHALL NOT produce a terminal failure warning. This presentation does not change retry eligibility or the existing per-revision backoff.
