## ADDED Requirements

### Requirement: Show live progress for the owned private audit
A current admitted TODO audit SHALL present one live status row below the editor in TUI, and equivalent plain status text in RPC when supported. It SHALL label TODO audit, the actual active phase, elapsed time since logical admission, the current whole-attempt number and limit, and the separate terminal-answer number and limit when known. Phases SHALL distinguish preparing a child, waiting for the model, executing admitted evidence helpers, validating a result, and requesting a correction when those stages occur. Helper-only progress and native provider recovery SHALL NOT advance the terminal-answer counter. The row SHALL prioritize identity, phase, and both counters ahead of secondary detail at narrow widths. It SHALL NOT replace the TODO board, expose private content, affect work accounting, or add messages or model requests. The row SHALL clear when the audit settles or loses authority; late updates from that audit SHALL NOT repaint or clear a successor.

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

### Requirement: Classify and bound the terminal audit warning
After the last failed attempt of a still-current TODO audit, its single human-only terminal warning SHALL distinguish final invalid-result exhaustion, setup failure, and execution failure. It SHALL preview only the final nonblank error, sanitized and limited to two display rows including its label and an in-width ellipsis on truncation. Width SHALL use terminal display columns measured at emission, with an 80-column fallback, accounting for host padding. A separate evidence clause SHALL give the verified full absolute path to the final attempt's retained private JSONL or an explicit unavailable reason. The path SHALL NOT be clipped to the preview limit. The warning SHALL NOT expose private transcript excerpts or include the diagnostic in main-model context. Recovery, cancellation and loss of authority SHALL NOT produce a terminal failure warning. This presentation does not change retry eligibility or the existing per-revision backoff.

#### Scenario: Final error is wider than the terminal
- **WHEN** the final error is multiline or contains wide characters and does not fit within two display rows
- **THEN** the one warning clips only the sanitized error preview and shows an ellipsis within the second row; the exact verified path remains copyable separately.

## MODIFIED Requirements

### Requirement: Correct invalid terminal answers in the same audit child
The plugin SHALL allow at most three terminal result answers per whole attempt, including the first. A normally completed answer that does not submit the designated result, a rejected tool batch, or a result that fails validation SHALL receive a concrete correction in the same child while budget and authority remain. The correction SHALL identify the specific rejected rule when known, a safe item or field identifier when relevant, and the next permitted action: use `write` alone to submit the complete result at the designated result file. Unknown details SHALL NOT be invented. Corrections SHALL NOT echo arbitrary arguments, malformed payloads, or private transcript excerpts, relax validation, or publish an invalid answer as a board result. The operator SHALL see an actual re-ask in the live audit status instead of a separate per-answer warning. Native provider recovery SHALL remain separate. Valid helper-only progress is not a terminal answer. The four evidence calls available to one logical TODO review SHALL be shared across its children and corrections, not replenished on a fresh fork. A designated result write alone SHALL remain available at zero and SHALL NOT spend a helper call.

#### Scenario: A bad evidence label is not a missing task
- **WHEN** a proposed update for #31 cites a source outside the allowed original records, or the response instead omits requested #39
- **THEN** the first correction identifies `#31.sources` and the invalid reference when safe; the second identifies missing `#39`
- **AND** the same-child answer budget and separate final-failure notice are preserved.

#### Scenario: The child says “done” instead of calling write
- **WHEN** the child finishes the first answer with ordinary text and no result write
- **THEN** the same child is told that no result was submitted and is asked to write the complete result at the designated path; audit progress reflects the actual correction without emitting a warning
- **AND** a valid second answer ends the inquiry without opening a new child or publishing the text reply.

#### Scenario: A mixed batch and a wrong destination need different corrections
- **WHEN** a child requests a designated result write and a helper in one response, or requests a lone write to a different destination
- **THEN** no call in that batch executes, and the re-ask distinguishes the mixed batch from the wrong destination without quoting unintended paths or arguments.

#### Scenario: Wrong tool, then exhaustion
- **WHEN** all three terminal answers use a rejected tool batch or fail result validation
- **THEN** disallowed effects do not execute, only answers 1 and 2 can cause a same-child correction, and answer 3 fails this whole attempt
- **AND** if all three whole attempts fail this way there are at most nine terminal answers in three children, not a fourth child; this is not a cap on provider requests.

#### Scenario: Replacement does not replenish evidence calls
- **WHEN** the first child uses three of the review's four evidence calls before its provider fails
- **THEN** the replacement child can use at most one further evidence call, and can still submit a valid result with `write` after that call.

#### Scenario: No child response to correct
- **WHEN** the prompt settles without an assistant response of its own, or the provider returns an execution error after native recovery
- **THEN** the failure does not consume a format correction or validate an inherited reply; the current job uses the next whole attempt if available.
