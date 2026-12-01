# forked-todo-maintenance Specification Delta

## MODIFIED Requirements

### Requirement: Check on attachment, absolute loop checkpoints and independent work deadlines
The owning session SHALL check its selected branch immediately on startup or resume (the initial or “0” check), then on positive multiples of thirty ordinary main loops counted from that branch's origin. It SHALL NOT reset the branch count on resume, dispatch historical checkpoints or round a recent activation backward to a past checkpoint. A first ordinary-work deadline crossing SHALL check without a main loop. Manual checks and these independent triggers SHALL use the same eligibility, pending work and reservations. A check with no eligible demand SHALL start no inquiry. Model availability, a closed replayable parent prefix and owner authority are still required to dispatch.

#### Scenario: Activity at loops 18, 19 and 20
- **WHEN** three tasks start across loops 18, 19 and 20 with no independent trigger, a fourth enters `in_progress` in loop 30 itself, and all four are still active at the end of loop 30
- **THEN** the loop-30 check includes the final loop's activation and sends one group question for the four IDs; there were no per-activation calls at 18, 19 or 20.

#### Scenario: Resume at 467, including repeated attachment
- **WHEN** the owner attaches to a branch at 467 completed ordinary loops
- **THEN** it checks immediately, recovers outstanding demand once, and the next loop checkpoint is 480, not 497. Reattaching at 467 or starting at an exact multiple must not duplicate an unchanged question.

#### Scenario: Child work while the foreground is waiting
- **WHEN** the branch stays at loop 467 and ordinary child work takes an item past its 30-minute work limit for the first time
- **THEN** the time trigger can dispatch it together with other accumulated demand at a safe anchor without waiting for 480. Idle time, private review time and cooldown expiry alone do not constitute new evidence about an unverified item.

### Requirement: Finish retries before parent writeback or final failure reporting
The plugin SHALL hand off at most one accepted decision per job to the existing guarded writeback. A rejected, partial or unverified board operation, checkpoint, refresh or receipt failure after handoff SHALL NOT restart the inquiry. If all three whole attempts fail while the job is current, the plugin SHALL issue exactly one human-only terminal warning. It SHALL identify the audit and final failure, include a bounded terminal-safe preview of the last error when present, and give the verified full absolute path to the last attempt's retained private JSONL or an explicit unavailable reason. It SHALL NOT substitute an earlier child or the parent, expose the transcript to the main model, mark a review accepted, or trigger a main turn. Due items SHALL remain subject to existing per-revision backoff, not immediate re-enqueue.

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

### Requirement: Accumulate one unsplit question per dispatch
The owner SHALL accumulate outstanding demand across trigger sources and missed opportunities on its current branch. At the first permitted dispatch it SHALL reconcile against the live board and submit the union of all still-applicable pending and newly eligible items in **one** private inquiry, with one result requested per ID. It SHALL NOT queue historical invocation snapshots, divide that union into count-limited calls, or run two logical inquiries at once. A valid decision SHALL produce at most one parent receipt reporting actual item-level outcomes. Bounded corrective answers and whole attempts of the same logical inquiry are not independent batches.

#### Scenario: Missed windows accumulate items, not jobs
- **WHEN** #2 and #3 qualify at loop 30, #4 qualifies at 60, and a usable parent prefix first becomes available at 67
- **THEN** exactly one inquiry asks for `{2,3,4}` at 67, without waiting for 90. An ID needed both for concurrency and for periodic maintenance occurs once.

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
