# Ryczałt IT — Google Play release kit

App: **Ryczałt IT**, package **pl.investory.accounting** (intentionally retained), category Finance, free, default language Polish.

## Closed-testing scope

The standalone Android app imports KSeF invoices and corrections, supports selected manual PL/EU invoice cases and FX conversion, and estimates monthly taxes for supported 2026 periods. Payments are local records and reminders use Android scheduling. Portable JSON backups are opt-in, unencrypted, and exclude the KSeF token. Explain this before real financial data is used.

## Prepare the release

1. Publish the approved [privacy policy](privacy-policy.html) on public HTTPS. Verify it opens without signing in. Enter it in Play Console. The app includes the policy under **Ustawienia → Dane lokalne i prywatność → Polityka prywatności**.
2. Use the [Polish listing](listing/pl-PL.md), [English listing](listing/en-US.md), and current anonymized screenshots from the candidate APK. Keep the official sources and independence statement. Update Data Safety from the final signed bundle and check App access, content rating, ads, target audience, and relevant financial features declarations.
3. Confirm the highest Android version code already used in **Play Console → App bundle explorer**. Run **Google Play Android AAB** on the exact candidate revision with a higher `version_code`. Use the existing upload key. The last owner-confirmed Alpha release is code 7 (0.1.0); select at least 8 and higher than every intervening upload. The manual workflow verifies the known upload certificate, checks the embedded R8 map against the generated map, and records the source SHA and hashes. Retain the AAB (30 days in Actions) and evidence (90 days in Actions) in a secure long-term archive while that version is distributed. The workflow does not upload or publish it.
4. Install or upgrade via **Internal testing** on a physical Android device. Observe onboarding with and without KSeF access, a complete 2026 month, a corrected sale, manual EU/NBP entry, duplicates, backup round-trip, and a reminder opening the right month. Record the source SHA, version code and device.
5. Prepare the Closed testing track, tester list, opt-in link and feedback address. If the account is subject to Google's newer personal-account requirements, production access requires at least 12 testers continuously opted in for 14 days.

Reviewer route without credentials: confirm a permitted company profile, skip KSeF, then explore **Pulpit**, **Faktury → Dodaj fakturę spoza KSeF**, **Podatki** and **Ustawienia**. Full accounting acceptance requires a separately authorized KSeF profile. Do not send KSeF tokens, real invoices or backup files through ordinary feedback.

## Fix for missing PLAY_UPLOAD_KEYSTORE_BASE64

When the `Google Play Android AAB` workflow fails at `Configure Play upload signing` with `Missing signing secret PLAY_UPLOAD_KEYSTORE_BASE64`, the repository has not been configured with the upload key. This cannot be solved by rerunning CI or changing application code. The secrets must be set once by a repository administrator.

1. **Check whether this package has already been uploaded to Google Play.** If `pl.investory.accounting` has a registered upload certificate, use the **same existing keystore**. Do not create a replacement key without using Google Play's upload-key reset process.
2. If this is its **first ever Google Play upload**, create a new *private* keystore **on your own trusted computer** (not in GitHub Actions). For example, in Git Bash, macOS Terminal, or Linux:

   ```sh
   # Choose a private directory OUTSIDE the repository and back up its contents securely.
   mkdir -p "$HOME/secure-play-keys"
   keytool -genkeypair -v -keystore "$HOME/secure-play-keys/ryczalt-it-upload.jks" \
     -alias ryczalt-upload -keyalg RSA -keysize 4096 -validity 10000 \
     -storetype PKCS12 -dname "CN=Ryczalt IT Upload, O=Independent Developer, C=PL"
   ```

   Provide a strong keystore password. For PKCS12, keep the key password equal to the store password.

3. Install the official GitHub CLI, sign in with `gh auth login`, and from this repository checkout execute:

   ```sh
   bash scripts/setup-play-upload-secrets.sh \
     "$HOME/secure-play-keys/ryczalt-it-upload.jks" ryczalt-upload
   ```

   The helper checks the keystore and alias locally, asks for both passwords without echoing them, then sets all four repository Actions secrets through `gh secret set` using stdin. It does not upload the keystore to the Git repository.

4. Keep an **offline backup** of the keystore, its alias and both passwords. Treat the key as a sensitive credential. Verify the secret **names** (not values) under **GitHub → Settings → Secrets and variables → Actions → Repository secrets**.
5. From **Actions → Google Play Android AAB → Run workflow** on `main` with the selected version code, build again and download the `ryczalt-it-play-aab` artifact. Upload the resulting signed AAB to your Play Console internal testing track.

If the failure persists after all four secrets exist, read the new job log. Do **not** replace the keystore just to obtain a green job.

## Important
- The generated AAB is signed with the **upload key** you provide, not the Google Play app-signing key.
- The workflow intentionally fails if signing secrets are missing; it never creates a new signing key.
- The existing EAS submit workflow is not used; manual console upload is the safest first release.
- Verify the native Expo KSeF crypto module on a physical Android device before a public release.
- Verify final manifest/SDK data flows before finalizing privacy policy or Data Safety declarations.
