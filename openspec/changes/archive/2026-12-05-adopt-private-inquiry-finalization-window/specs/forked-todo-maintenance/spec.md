## MODIFIED Requirements

### Requirement: Correct invalid terminal answers in the same audit child
The plugin SHALL allow at most three ordinary terminal result answers per whole attempt, including the first. A normally completed answer that does not submit the designated result, a rejected tool batch, or a result that fails validation SHALL receive a concrete correction in the same child while budget and authority remain. The correction SHALL identify the specific rejected rule when known, a safe item or field identifier when relevant, and the next permitted action: use `write` alone to submit the complete result at the designated result file. Unknown details SHALL NOT be invented. Corrections SHALL NOT echo arbitrary arguments, malformed payloads, or private transcript excerpts, relax validation, or publish an invalid answer as a board result. The operator SHALL see an actual re-ask in the live audit status instead of a separate per-answer warning. Native provider recovery SHALL remain separate. Valid helper-only progress is not a terminal answer. The four evidence calls available to one logical TODO review SHALL be shared across its children and corrections, not replenished on a fresh fork. A designated result write alone SHALL remain available at zero and SHALL NOT spend a helper call.

After the fourth evidence call without a submitted decision, the same child SHALL be explicitly prompted to finalize through the designated result file on its next model request. Up to five result-only rounds SHALL use a separate allowance from ordinary terminal answers and whole attempts. A valid decision SHALL end the window immediately; window exhaustion SHALL use the existing retry policy. Existing validator and board-commit rules SHALL remain in force.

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
