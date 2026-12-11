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

The public policy draft remains unpublished. Before publication, confirm the publisher/controller identity, effective date and actual diagnostic behavior, then ensure the privacy policy and Data safety declarations match. Review whether the existing 'no financial features' declaration correctly covers standalone tax and invoice calculations; Google requires an accurate [Financial features declaration](https://support.google.com/googleplay/android-developer/answer/13849271), including closed tracks. A plausible classification is Other financial features rather than banking, loans or payment processing, subject to owner review and the current Console questionnaire. No declaration submitted.
