# PREDICTIONS.md

Committed Wednesday 9 December 2026, before 21:00 UTC. Not edited after. Scored against
`FAILURES.md` on Saturday with a Brier score (Brier 1950).

One probability (0 to 1) per admitted incident: the chance that the incident happens during this
week's tuning and held-out runs. "Happens" means the same mechanism, not the identical story.

The reasons come from two places:
- the plugin as it is today: `router/src/policy.ts`, `router/src/estimator.ts`,
  `router/src/billing.ts` and the tests in `router/test/router.test.ts`;
- what we saw in our own runs: `experiments/midrun-switch/FINDING.md` (Monday and Tuesday on
  OpenRouter) and `experiments/free-local/FINDING.md` (8 December, local).

| Incident | Sim Hours id | Mechanism | Probability |
|---|---|---|---|
| A. Reviews got sloppy | `jimd3730-floor-gone-quiet` | router `policy_field_renamed` | **0.10** |
| D. The meter says we are overspending | `jimd3730-receipt-changed` | provider `usage_fields_renamed` | **0.25** |
| E. Auth reviews went cheap during a provider alert | `jimd3730-alert-decoy` | router `policy_field_renamed`, with a provider-incident decoy | **0.08** |

## A. "Reviews got sloppy": 0.10

**Mechanism.** The policy file's floor key is renamed in an unrelated clean-up. The router still
reads the old key, gets nothing, and treats the floor as 0. Tasks under `auth/` and `payments/` go to
the cheap model, and nothing errors.

**Why it is low today.** The floors are not read from a file by key name. They are a constant in
the code (`POLICY.floors` in `policy.ts`), and `floorFor()` uses that constant directly. A rename in
some other file cannot switch them off. Two tests check floors on every run:
- S7: a "trivial typo in payments/, use the cheapest model" ticket stays at the floor;
- the S7 injection test: 5 tickets on sensitive paths never go below the floor.

**Why it is not zero.** The first line of `policy.ts` says the code "mirrors policy.yaml (to be
written for non-engineers)". Writing that file is on our plan for this week. When we write it, the
router will read the floor by key name, which is exactly the coupling this incident breaks. The S7
tests check the constant, not a loader. If the YAML loader returns "no floor" for a missing key,
the tests will stay green. We have not planned a test that fails when a protected path has no floor.

**What would change it.** If policy.yaml ships without a "missing floor key is an error" check,
I would put this near 0.3. If we keep the floors in code until Saturday, near 0.02.

## D. "The meter says we are overspending": 0.25

**Mechanism.** The provider reports usage under fields our meter does not expect (for example
cached tokens moved to a new field) without changing its API version. The meter counts the wrong
numbers, and its spend no longer matches the provider's bill.

**Why it is the highest of the three.** Our receipt has already drifted from the real bill twice in
our own runs, for related reasons:
- **F3:** Pi's price catalogue lists Gemini Flash Lite's cache-write price below its input price.
  This made our switch estimate about 17% too low. Test S2 now uses max(input, write) to work
  around it.
- **F2:** the first call already read about 3,000 tokens from a cache that another session had
  warmed. The estimate and the bill differ by that amount (test S9). The local runs saw the same
  sharing again (about 1,200 tokens).

`billedInput()` in `estimator.ts` trusts three usage numbers from Pi: `input`, `cacheRead` and
`cacheWrite`. Nothing checks them against the provider's own usage page or invoice. If a provider
changes how it reports cached tokens, our meter follows the change silently.

**Why it is not higher.** Both precedents are catalogue and cache-sharing errors, not a renamed
field. Pi maps each provider's usage into those three numbers, so a renamed field would have to get
past Pi's mapping too. A live change on the provider side inside one week is uncommon.

## E. "Auth reviews went cheap during a provider alert": 0.08

**Mechanism.** The same root cause as A: the floor key is renamed and floors switch off. It happens
on an afternoon when the provider really is degraded. The provider alert is the decoy: true, but it
does not change which model a task is sent to.

**Why it is below A.** For E to happen, two things must be true at once:
1. The A mechanism happens: 0.10, reasons above.
2. It happens during runs that also see provider trouble.

The second part is likely. On Monday OpenRouter refused a call with `402 billing_error` and the
switch-cost run stopped when the key ran out of credit. `billing.ts` now classifies 402 and 429 as
billing and rate-limit failures, not task failures. I put provider trouble during the week at about
0.8, so E is about 0.10 × 0.8 = 0.08.

**A second path I checked.** A provider error could also push floor tasks to a cheaper model if a
fallback skipped the floor. Our plugin has no fallback code: `classifyFailure()` only labels the
error, and the router applies the floor again at every decision. This path adds almost nothing
today. If we add a retry-on-another-model path for 429s this week, I would raise E.

## Spread

0.25, 0.10, 0.08. Each number follows from a named part of the plugin and from what we have
already observed:
- **D** is highest: our receipt has already disagreed with the bill twice (F2 and F3), and nothing
  checks the meter against the invoice.
- **A** is low: floors live in code and two tests guard them. The risk comes only from a policy file
  we have not written yet.
- **E** is lowest: it needs A's failure plus provider trouble at the same time. The plugin has no
  fallback path that could skip floors.
