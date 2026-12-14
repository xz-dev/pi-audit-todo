## ADDED Requirements

### Requirement: Scope follow-up requests to the reported outcomes
For both automatic and manual reviews, the owner SHALL tell the main agent which changes already took effect and which findings require action. The receipt SHALL assign instructions to the relevant items by outcome, not by review trigger. It SHALL give shared instructions once per group of affected items and state once that the audit grants no new authority. It SHALL NOT deny that follow-up is requested, expand the user's instructions or start another main turn.

- For an applied change, the receipt SHALL report the actual change and its reason as already applied, without requesting that operation again.
- For an `unverified` finding, the receipt SHALL identify the uncertainty and ask the agent to verify the facts before correcting the board. Missing evidence alone SHALL NOT be treated as proof of inactivity, completion or a reason to restart work.
- For unverified active work, the receipt SHALL ask the agent to continue outstanding work that the user still authorizes and that can proceed. It SHALL direct the agent to keep only work actually underway `in_progress`, record paused work as `pending` with a known prerequisite or resumption condition, and separate active and deferred portions when necessary without losing scope.
- For a write with an uncertain effect, the receipt SHALL ask the agent to check the persisted board before retrying. It SHALL limit any retry to a change that is still missing and valid.

#### Scenario: Two tasks lack evidence of parallel activity
- **WHEN** a combined maintenance and parallel review cannot establish current activity for #42 and #43
- **THEN** one receipt identifies what is unknown for each task and gives one set of instructions for both to verify progress, continue authorized work where possible and correctly track paused work
- **AND** the receipt neither demands simultaneous execution nor assumes either task has stopped.

#### Scenario: Only part of a task can proceed
- **WHEN** the reviewer reports that parser work on #5 is active but integration waits for #4
- **THEN** the receipt identifies both portions and asks the main agent to track them separately, keeping the active work `in_progress` and the deferred work `pending` with its prerequisite
- **AND** the audit does not create the split or mark the entire item paused or complete.

#### Scenario: A pending item has an uncertain prerequisite
- **WHEN** a periodic review cannot verify why a pending item is waiting
- **THEN** the receipt asks the agent to check the missing fact without instructing it to start the task solely because evidence is missing.

#### Scenario: Applied changes need no repetition
- **WHEN** a manual review only changes #9 from `in_progress` to `pending` because it depends on #4
- **THEN** the receipt identifies the applied change and reason without asking the agent to repeat the update, retry a write or resume #9.

#### Scenario: Mixed results need distinct actions
- **WHEN** a review applies a change to #9, lacks evidence for #10, cannot confirm whether a write to #11 persisted, keeps #12 and skips stale #13
- **THEN** one visible receipt reports #9 as applied, requests progress verification for #10 and asks the agent to check the persisted board for #11
- **AND** the receipt limits retry guidance to #11 and makes retry conditional on the change still being missing and valid
- **AND** it states the authority boundary once, omits #12 and #13, and does not trigger a turn.

## MODIFIED Requirements

### Requirement: Remind the main agent only about evidenced omissions
A due omission check SHALL assess whether the originating conversation establishes concrete unfinished work worth tracking. On a verified omission, the owner SHALL send the main agent an extension-attributed reminder identifying the missing work. It SHALL ask the agent to add the missing TODO and to continue that work if the user's existing instructions still authorize it and it can proceed. If the work is blocked, the reminder SHALL ask the agent to track it as pending with the known prerequisite or resumption condition. The omission result itself SHALL NOT create or modify any TODO, execute the work, grant new authority or start a new main turn. If nothing actionable remains, evidence is insufficient, the same omission has already been reported on the same evidence, or the result no longer applies to the current empty period, the owner SHALL send no omission reminder.

#### Scenario: A requested step was never tracked
- **WHEN** the user requested a fix and verification, the only TODO was the fix, and at the due check the original conversation establishes that verification is still outstanding
- **THEN** the main agent receives a reminder to add the verification TODO and to perform the verification if still authorized and feasible
- **AND** the audit starts no turn, runs no verification and leaves the board unchanged unless the main agent acts.

#### Scenario: Missing work depends on an external fixture
- **WHEN** the user requested integration testing but the required fixture is unavailable and the unfinished step is untracked
- **THEN** the reminder asks the main agent to add the pending TODO and record the missing fixture as the resumption condition, without asking it to bypass the blocker.

#### Scenario: Empty is the correct state
- **WHEN** the due check finds only a fully answered question, finished work, or an optional suggestion the user never requested
- **THEN** no omission reminder is sent and no TODO is created.

#### Scenario: Recheck or stale reply
- **WHEN** a later check finds the same omission on the same evidence, including after resume, or the board refills before a private answer returns
- **THEN** no duplicate or stale reminder reaches the main agent.
