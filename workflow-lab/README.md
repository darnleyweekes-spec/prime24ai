# Workflow Lab | Darnley Weekes

[Open the demo](https://prime24ai.com/workflow-lab/) or download index.html and open it locally. No build, login, API key or server required.

## Review the work

- Intake — change REQ-42 to REQ-43. Clear the owner to block the handoff. IDs are compared after trimming and case normalization against one fictional record.
- Document check — compare 8 hours at $75 with a $650 submission. Correct it to $600. The discrepancy clears, but the supervisor review remains. Either amount over $500 triggers review.
- Cited answers — select a question, then inspect the numbered source. The warranty question has no matching rule and goes to staff.

## Verify

Select **Run all tests** to execute 11 cases. Inspect the tests array and the intake, check and answer functions in index.html. Tests cover duplicate IDs, missing fields, assignment, price differences, the approval threshold, decimal rounding, invalid prices, a citation and an unsupported question.

GitHub Pages serves this directory from main. The browser runs all logic in memory. Reload to reset. No submissions or external API requests.

## Limits

These are small JavaScript examples using fictional inputs. The lookup uses exact matches. There is no language model, database, or enforced approval service. The checks do not measure the performance of separate Python projects or customer deployments.
