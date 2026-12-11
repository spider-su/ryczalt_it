# Data Safety review for standalone Android

Use this inventory to complete the Console form after inspecting the exact signed candidate. Keep the form and the public privacy policy consistent with the final bundle.

| Flow | Data and destination | On-device handling |
|---|---|---|
| Company lookup | NIP to the official Ministry of Finance VAT register | Company profile stored locally. |
| KSeF connectivity | Authentication requests and invoice reads against official KSeF | Token in SecureStore. Invoices, corrections, reviews, and calculations kept on the device. |
| NBP conversion | Currency and requested date range to public NBP tables | The selected rate and date may be saved with the invoice. |
| Manual invoices and payment records | No network request is needed to store these records | User enters accounting facts and marks payments locally. VAT and payment data may be included in an exported backup. |
| Reminder preferences | Android schedules notifications on the device | Verify permission, notification payload, and tap behavior on a physical candidate build. |
| Portable backup | The user chooses where to save unencrypted JSON | The file excludes the KSeF token and sync markers. The destination may be managed by a storage provider. Copies outside the app remain after deleting the local profile. |
| Diagnostics | The project includes Sentry. The hosted JS entrypoint initializes it when configured. | Inspect the standalone candidate manifest and run a network check before declaring native SDK collection or sharing. |

The standalone app does not require a Ryczałt IT account. Confirm the final declarations against the candidate's actual SDKs and behavior. Keep the reviewer instructions accurate if any flow needs an authorized KSeF profile. Google requires [Data Safety](https://support.google.com/googleplay/android-developer/answer/10787469) for closed tracks and [privacy information in the app and Console](https://support.google.com/googleplay/android-developer/answer/10144311).


## Compiled QA manifest inspection (2026-12-11)

The combined main native build [48786306114](https://github.com/spider-su/ryczalt_it/actions/runs/48786306114) succeeded; artifact 16524168142 contains an optimized QA APK (82,494,327 bytes; SHA-256 `feb65c67bdae35e32b464f5fc9fcaad43095c66f09cb06fec1efd32343469179`). Its compiled manifest identifies `pl.investory.accounting`, versionCode 3 (QA only), SDK 24–36, `allowBackup=false`, backup/extraction rules, Internet and notification permissions, and Sentry providers with `io.sentry.auto-init=false`. The archive contains native Sentry libraries for all four ABIs. The source standalone entrypoint renders FreeMobileApp by default; hosted JS initializes Sentry only in HostedApp. The standalone settings contain an in-app privacy policy text screen. These observations are **not** an assertion that the final signed Play bundle has no network collection; native SDK presence and initialization need actual candidate traffic/behavior verification (with synthetic data, no real KSeF tokens), and the native and JS configurations of the signed bundle must be checked independently.

The public policy remains unpublished. Controller identity and retention are confirmed; effective date is publication date. Before publication verify actual diagnostic behavior and ensure the privacy policy and Data Safety declarations match. Review whether the existing 'no financial features' declaration correctly covers standalone tax and invoice calculations; Google requires an accurate [Financial features declaration](https://support.google.com/googleplay/android-developer/answer/13849271), including closed tracks. A plausible classification is Other financial features rather than banking, loans or payment processing, subject to owner review and the current Console questionnaire. No declaration submitted.

## Signed Google Play Alpha v7 — review on 2026-12-11

**Scope:** pl.investory.accounting, versionName 0.1.0, versionCode 7, published Alpha. [AAB workflow 48824228867](https://github.com/spider-su/ryczalt_it/actions/runs/48824228867), source `7d397d099152f02b01bf1c04b440bf434b76680a`, artifact 16545106878, 57,592,916 bytes. SHA-256 `3bc033757ce19c3dc3525f310f6ff149bae55aaf4ecaa7e56239b10656138c23` recalculated from the downloaded signed bundle.

Static inspection of actual AAB ZIP and protobuf manifest:
- Android minSdk 24 / targetSdk 36; package and version match; `allowBackup=false`, SecureStore backup/extraction rules. No explicit cleartext override in the application manifest. No camera, microphone, location, contacts or advertising ID permission observed.
- Sentry init/performance providers and eight native Sentry library entries are present; `io.sentry.auto-init=false`, no native Sentry DSN metadata and no matching Sentry DSN URL pattern in Hermes bundle. Workflow builds `EXPO_PUBLIC_PRODUCT_TIER=free`, with telemetry disabled for build tooling / automatic Sentry symbol upload disabled; source initializes JS monitoring only in HostedApp and requires a configured DSN. These are static observations, not a guarantee of no SDK traffic.
- Hermes bundle contains official KSeF, VAT registry, NBP hostnames. Source shows HTTPS transport and RSA-encrypted KSeF token. Expo notifications dependency includes FCM-related manifest permissions; no app source push-token registration call was found. Verify SDK traffic on the distributed build, not just the debug APK. The separate promotional site uses analytics, but its static policy page ships no analytics script.
- In-app privacy screen is available via Ustawienia → Dane lokalne i prywatność → Polityka prywatności. Onboarding explains official VAT lookup before NIP entry (valid NIP triggers lookup automatically); KSeF setup explains read-only purpose and is skippable. Export explicitly warns about plaintext data and requires affirmative user action and a selected folder.

**Observed Console (app content, 2026-12-11):** privacy URL still points to `https://spider-su.github.io/ryczalt/privacy/` (different app). Data Safety states no collection/sharing and not encrypted. Financial features states none. All last edited 2026-11-22. Internal track v3 also appeared active; confirm it is exclusively internal and no older closed/open/production variants are still distributed. Do not assume v7 evidence applies to earlier releases.

### Proposed declaration matrix (owner review, not submitted)

[Google's definition of collection and sharing](https://support.google.com/googleplay/android-developer/answer/10787469) covers off-device transfers to third parties as well as the developer. Local-only processing is not collection; the user-initiated sharing exception does not automatically exempt collection. Do not assert ephemeral processing unless the recipient's actual retention satisfies Google's definition.

| Console category | v7 evidence | Recommended treatment before submission |
|---|---|---|
| Personal info — User IDs | NIP for sole proprietors is an identifiable tax ID; VAT GET includes NIP/date, KSeF POST includes NIP, encrypted token and auth identifiers. | Collected, required because company lookup is required, app functionality; treat as non-ephemeral absent verified recipient retention. Evaluate sharing conservatively; onboarding auto-lookup and resumed sync should not be silently treated as exempt. |
| Files and docs | KSeF document identifiers sent to retrieve XML; invoice body received, not uploaded. User-directed export sends JSON to selected storage provider, if cloud. | Declare collection for document identifiers; optional (KSeF and export can be skipped); document export sharing exemption generally applies to explicit, expected user choice, not collection. |
| Financial info — other financial info / purchase history | Tax/invoice/transaction facts kept locally; KSeF identifier and metadata query reveal invoice references; backup can contain financial details and transactions if user selects cloud. | Optional, functionality. Review financial categories for transmitted invoice references and cloud-export case; do not incorrectly claim all invoice amounts are sent to the vendor. |
| Other personal info, name/address | Profile name, REGON and address received from VAT registry and stored locally; counterparty fields are local; exported file may contain identifiers/name/address. | Do not label all received/local fields collected by default; check actual backup schema and provider-dependent off-device export for affected data types, including third-party personal data. |
| NBP exchange rate | Currency and date range only, no amount, account or invoice identifier. | No independent financial-data declaration solely for public rate lookup. Assess technical identifiers if observed by SDK/runtime. |
| App info and performance; device/other IDs; app activity | Sentry disabled in free entrypoint and manifest; no app source push registration; no ads. | No positive evidence of these data types being collected by standalone app. Verify startup, error, reminder and network traffic before final answer. Do not make a blanket no-collection declaration based only on SDK configuration. |
| Encryption in transit | Official API HTTPS; Android target 36 default cleartext restrictions; no known cleartext requests. | Yes for verified in-scope app network requests, after checking exact build runtime/SDK destinations. Unencrypted exported JSON concerns at-rest protection, not HTTPS; provider-selected transport must be considered separately. |
| Deletion request mechanism / account creation | No Ryczałt IT account on free app; active profile deletion, uninstall/clear app data, support email. | No account creation. State local deletion accurately and provide support contact for data the publisher possesses; do not promise erasure of KSeF/registry/provider copies. Verify form question and actual deletion behavior including previous profiles. |

**Financial features:** review current form for Other financial features (invoice/tax/ZUS calculation and accounting tool). Not a bank, lender, wallet, investment service, money transfer app, or government app. [Google financial declaration guidance](https://support.google.com/googleplay/android-developer/answer/13849271).

### Publication checklist

- [x] Review named signed AAB against source/SDK config and capture current Console declarations.
- [x] Expand dedicated Polish privacy policy (local data, specific external transfers, safeguards, optional plaintext backup, retention/deletion, rights, support, site separation). Static route /privacy/ is the candidate URL.
- [x] Owner confirmed Alex Kotik, alex.kotik.net@gmail.com, no address supplied, and purpose-based support correspondence retention. Policy uses publication date as effective date; draft notice removed. Review hosting/email recipient and transfer arrangements as applicable.
- [ ] Verify distributed release network destinations (clean launch/offline, synthetic or permitted test NIP, skipped and configured KSeF in authorized test environment, NBP and reminders; avoid real secrets, invoice data, or sensitive traffic logging). Use production KSeF only when separately authorized; lack of real authorized connectivity is not a pass.
- [ ] Resolve all active non-internal release scope, sharing exemptions and cloud export classification. Check complete app-specific policy consistency with in-app text; publish only reviewed policy. For next AAB, add direct HTTPS link and more precise disclosures before any automatic lookup/sync where necessary.
- [ ] Merge after owner review; verify live HTTPS 200 on `https://ryczalt-it.smart-box.workers.dev/privacy/` with correct app title and no analytics, no login/geo restriction. Change IT Play Console policy URL and complete Data Safety / financial features with verified final selections; preview, secure owner confirmation, submit and verify review status.
- [ ] Confirm any resulting changes in publishing overview, without touching rental app or Alpha release. No policy or Store declaration has been submitted by this review.

Do not include actual user credentials, tax records, backup files, or identifiers in evidence.
