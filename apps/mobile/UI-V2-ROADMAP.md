# Ryczałt IT — UI v2 roadmap

Keep four tabs, local JSON, KSeF-only invoices, existing calculations and navigation state. Reuse approved semantic palette; no new dependencies. Keep all UI v2 stages in PR #102, with separate reviewable commits.

| Stage | Scope | Acceptance |
| --- | --- | --- |
| 1 | Design tokens, shell, compact tabs | Safe areas, selected tab accessibility, Android back, onboarding and workspace state preserved |
| 2 | Dashboard, month selector, sync status | Earnings first, monthly/yearly view, upcoming payments, distinguish empty/partial/error |
| 3 | Invoice list, details, counterparties | Search, correction provenance, VAT rules; never edit original KSeF values |
| 4 | Taxes, calculation details, payments | Independent PIT/VAT/ZUS, expandable breakdown, actual payment status; no annual PIT-28 label for monthly advance |
| 5 | Annual charts and B2B simulator | Missing data not zero; forecasts isolated; responsive labels and negative values |
| 6 | Settings and onboarding | Group settings, configuration history, token security, reminders, privacy; show only implemented features |
| 7 | Quality and release | Loading/offline/error states, accessibility, small screens, font scaling, Android APK, anonymized store screenshots |

## Release gates
Run existing mobile typecheck and unit tests, build Android APK, verify navigation and hardware back on device, compare same invoice fixtures and tax results before/after. No new financial assumptions in UI commits. Track tax correctness defects separately (fuel VAT classification, correction period warnings, missing-month semantics). Never use illustrative amounts as live data.

## Stage 1 scope
Introduce spacing, radius and typography tokens; apply them to existing shell and settings/onboarding layout, improve selected tab indicator and target sizes. Retain current semantic palette. Dashboard and screen-level redesign follow separately. CI and device checks are required before merge.

## Final device acceptance checklist
- [ ] Complete onboarding with and without a KSeF token; resume setup and navigate back.
- [ ] Verify four tabs, month selection, B2B back navigation, small screens and large font settings.
- [ ] Verify empty, offline, partial import and error states, long invoice lists and correction provenance.
- [ ] Confirm PIT/VAT/ZUS together, undo confirmation, and verify changed amounts after a correction.
- [ ] Compare identical invoice fixtures and tax results with the base revision; record any discrepancies.
- [ ] Install the standalone release APK and record device acceptance before merging.
