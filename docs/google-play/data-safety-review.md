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
