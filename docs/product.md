# Prime24AI product review

Based on the supplied founder brief and its Ronnie Fieg interview time references. Darnley Weekes owns the final decision.

## Before building · 08:23

Run these commands from the repository root with Node 24. Use a new private path for each review. The draft command refuses overwrite. Keep even drafts outside source control and out of CI logs.

    npm run review -- draft ../candidate.json
    npm run review -- backlog ../candidate.json
    npm run review -- report ../candidate.json
    npm run review -- check ../candidate.json

Edit the JSON between steps. Start on hold. For each decision field cite an observation, date and evidence reference. Who needs it? Would Darnley use it himself? What confirms the problem? How does it improve today's alternative? Who would miss it? Can we maintain it profitably? Does it deserve the brand? Record tradeoffs in rationale and set verdict to build only after review. Otherwise hold or reject. A competitor's success alone is insufficient.

## Listening and distribution · 29:00–35:44, 51:16, 01:02:39, 01:27:33

Review voluntary mail from Builds and Evaluation and existing inquiries weekly. Save de-identified observations privately. Each feedback entry needs date, source, request and outcome. Record the expected behavior, actual friction, follow-up owner and eventual resolution. With permission, ask the tester to verify the fix. Never require promotion, a purchase or a public quote.

Monthly, try accessible alternatives firsthand on the same task. Each research entry needs date, source, request, works, friction, overlooked and improvement. Use a consistent short request name across both lists. Backlog groups matching names and orders by observation count. Inspect unique sources, severity and measurable benefit before choosing a community project. Preserve contrary evidence.

Give visitors a useful interactive example, stable link, downloadable assessment and implementation walkthrough. Show sample inputs, expected output, human escalation and support steps in that order in demos and onboarding. Fix confusing steps before buying more reach.

## Economics and capacity · 43:46

Use numeric inputs in one currency and one period per evaluation. Identify source, period, assumptions and uncertainty. Report actuals separately from forecasts. Unknown values stay blank and block a complete report. Count unique qualified visitors with a documented problem and fit, completed demonstrations, returning users, paying customers at close, opening customers still paying, verified outcomes and attributed referrals. Retention divides retained by opening customers. Record outcome baselines, dates and changes in the evidence source. Never infer them from page views.

For paid work use kind paid. Compare one proposed scope with its attributable costs over the same horizon. Price is proposed consideration. Revenue is recognized revenue. Enter mutually exclusive delivery, maintenance, support, debt and development hours at a loaded hourly cost. Include infrastructure and reserve existing commitments before entering available hours. Record the maintenance plan and debt items in the evidence. Report calculates direct costs including debt time, gross margin before development, development cost, available hours remaining and revenue per delivery hour. Set targetMargin as a fraction based on documented sustainable costs. Zero denominators return null.

Subtract price, customer implementation hours at customerHourlyCost and otherCustomerCosts from documented economic benefit. Hold if net benefit is nonpositive, margin misses target, development is not recovered or planned work exceeds capacity. Improve value, narrow scope or advise against purchase. Recheck pessimistic assumptions. For kind free enter total plannedHours and remaining availableHours at top level and document funding and upkeep in profitability.

## Acceptance and Prime24 Mondays · 39:10, 01:10:11, 01:54:12

1. Each Monday select one evidenced request. Prepare a working tool, workflow improvement, Codex project, requested feature, engineering breakdown or verified case study. The Monday 09:17 UTC workflow builds the current revision and runs QA. A human selects the change and evaluates usefulness. Skip publication if nothing qualifies.
2. In acceptance record the prototype link, Darnley's actual internal workflow, friction, edge tests, refinement, before/after comparison, verification and onboarding walkthrough. Test empty, invalid, duplicate and boundary inputs, failure recovery, accessibility, mobile, links and existing integrations. Run npm test and npm run build. Serve dist locally and repeat the demo. Keep verified false until checks pass.
3. Append a searchable article with a permanent unique id in builds/index.html for every meaningful project. Mirror the release fields including problem, intended user, working demonstration, implementation decisions, architecture, stack, failures, tests and results, improvements, limits, dated version history and release date. Mark unknowns explicitly. Distinguish planned dates from confirmed releases. Never expose internal notes.
4. Set version to the exact candidate commit. Obtain explicit public release approval. Record reviewer, matching version and reference privately. Run check and independently verify the reference and evidence. The CLI checks completeness and calculations only. It cannot authenticate approval or prevent a direct push. Require review of main in repository settings before relying on enforcement.
5. Only after approval merge the reviewed revision. Verify live routes, demo, download and contact behavior. Record the actual release date and subsequent outcomes. If a regression occurs, halt rollout and restore the last approved revision through a reviewed revert. Retain history and feed failures back into acceptance.
