## MODIFIED Requirements

### Requirement: Check on attachment, absolute loop checkpoints and independent work deadlines
On startup or resume, the owning session SHALL run one initial check on its selected branch after the first ordinary main loop completed after attachment. Attachment alone SHALL NOT trigger this check; neither replayed history nor an aborted, failed, or still-open loop SHALL satisfy it. Explicit branch navigation SHALL continue to check the newly selected branch immediately under the existing eligibility rules.

The owning session SHALL also check on positive multiples of thirty ordinary main loops counted from the branch's origin. It SHALL NOT reset the branch count on resume, dispatch historical checkpoints or round a recent activation backward to a past checkpoint. If the first new completed loop is also an absolute loop checkpoint, both triggers SHALL result in one check. A first ordinary-work deadline crossing SHALL check without a main loop. Manual checks and these independent triggers SHALL use the same eligibility, pending work and reservations. A check with no eligible demand SHALL start no inquiry. Model availability, a closed replayable parent prefix and owner authority are still required to dispatch.

#### Scenario: No startup audit while idle or after an aborted first loop
- **WHEN** the owner attaches to a branch with eligible demand and no independent trigger fires
- **THEN** attachment and idle time start no inquiry
- **AND** an aborted or still-open first loop does not trigger the initial check
- **AND** the first completed ordinary main loop triggers one check against the current board.

#### Scenario: First loop on an empty board
- **WHEN** the first ordinary main loop completes after startup and the board is empty
- **THEN** the initial check starts no inquiry.

#### Scenario: Activity at loops 18, 19 and 20
- **WHEN** three tasks start across loops 18, 19 and 20 with no independent trigger, a fourth enters `in_progress` in loop 30 itself, and all four are still active at the end of loop 30
- **THEN** the loop-30 check includes the final loop's activation and sends one group question for the four IDs; there were no per-activation calls at 18, 19 or 20.

#### Scenario: Resume at 467, including repeated attachment
- **WHEN** the owner resumes a branch at 467 completed ordinary main loops with outstanding eligible demand and no independent trigger fires
- **THEN** it does not check at attachment, runs its initial check at 468, and next checks on the absolute loop checkpoint at 480
- **AND** repeated attachment does not replay historical checkpoints or duplicate an unchanged question.

#### Scenario: Initial check and periodic checkpoint coincide
- **WHEN** the owner resumes at loop 479 and completes the first new ordinary main loop
- **THEN** the initial check and the absolute loop-480 checkpoint produce one check, and any later absolute checkpoint keeps its original schedule.

#### Scenario: Child work while the foreground is waiting
- **WHEN** the branch stays at loop 467 and ordinary child work takes an item past its 30-minute work limit for the first time
- **THEN** the time trigger can dispatch it together with other accumulated demand at a safe anchor without waiting for the first new ordinary main loop or for 480. Idle time, private review time and cooldown expiry alone do not constitute new evidence about an unverified item.

#### Scenario: Explicit branch navigation and manual check remain independent
- **WHEN** the user explicitly selects a different branch or runs `/todo-audit` with eligible demand before the first new ordinary main loop
- **THEN** that trigger can check and dispatch eligible demand at a safe anchor without waiting for the initial check.
