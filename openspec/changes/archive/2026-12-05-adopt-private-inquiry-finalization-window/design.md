## Context

Todo supplies a four-call evidence profile and validates the existing task choices through the shared file-mode driver.

## Goals / Non-Goals

Use the new packaged driver without changing scheduler behavior, task reconciliation, or the result schema.

## Decisions

Let the shared runtime detect the end of the last admitted batch. Verify using the installed runtime driven through the Todo audit entry rather than duplicating the helper guard.

## Risks / Trade-offs

Tests with a fake settled result alone do not prove the next provider request is result-only; inspect the provider request and board effects.
