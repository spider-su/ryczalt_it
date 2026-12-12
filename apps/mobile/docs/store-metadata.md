# Ryczałt IT — Google Play listing

Scope: standalone Android, pl.investory.accounting, published Alpha 0.1.0 (7). Not the hosted Investory Accounting product.

## Polish listing (pl-PL)

Name: Ryczałt IT

Short description: Faktury KSeF, podatki, VAT i ZUS dla jednoosobowej działalności.

Full description:

Ryczałt IT to aplikacja dla przedsiębiorców rozliczających działalność gospodarczą na ryczałcie, szczególnie specjalistów IT pracujących na kontraktach B2B.

Kontroluj przychody, faktury, podatki i składki ZUS w jednym miejscu.

Najważniejsze funkcje:
• Pobieranie faktur bezpośrednio z KSeF.
• Obliczanie podatku ryczałtowego, VAT i składek ZUS.
• Miesięczne podsumowania przychodów i zobowiązań.
• Obsługa faktur krajowych i zagranicznych.
• Pobieranie kursów walut NBP.
• Uwzględnianie korekt faktur.
• Oznaczanie opłaconych zobowiązań.
• Przypomnienia o terminach płatności.
• Lokalne przechowywanie danych oraz eksport kopii zapasowej.

Nie musisz zakładać dodatkowego konta. Integracja z KSeF jest opcjonalna.

Ryczałt IT jest niezależnym narzędziem wspomagającym rozliczenia. Nie jest oficjalną aplikacją Ministerstwa Finansów i nie zastępuje profesjonalnego doradztwa podatkowego.

## Listing configuration

- Category: Finance (confirm existing Console category).
- Support: alex.kotik.net@gmail.com
- Website: https://ryczalt-it.smart-box.workers.dev/
- Privacy URL candidate: https://ryczalt-it.smart-box.workers.dev/privacy/ — do not enter until deployed and verified; see PR #128.
- Data Safety and financial features: separate review, see docs/google-play/data-safety-review.md. Do not infer declarations from listing text.
- No additional account required. KSeF is optional; reviewers can skip it and use manual fictional records. Do not provide real credentials.

## Screenshot capture and upload manifest

Capture actual published Alpha v7 UI, Polish locale, fictional records only. Use consistent theme, device and typography; export 1080 × 1920 PNG, no alpha, no personal identifiers, credentials, notifications or real invoices. Optional headlines must not obscure the UI. Do not fabricate app screens.

| Order | Filename | Screen | Headline |
|---|---|---|---|
| 1 | 01-dashboard.png | Monthly dashboard | Wszystkie rozliczenia w jednym miejscu |
| 2 | 02-taxes.png | Tax and ZUS summary | Wiesz, ile podatku i ZUS zapłacisz |
| 3 | 03-invoices.png | Invoice list | Faktury w jednym miejscu |
| 4 | 04-manual-invoice.png | Manual invoice | Faktury krajowe i zagraniczne |
| 5 | 05-payments.png | Payment confirmation | Kontroluj swoje zobowiązania |
| 6 | 06-privacy.png | Local data settings | Dane księgowe na Twoim urządzeniu |

Use manually entered fictional invoices for the invoice list unless an authorized synthetic KSeF test environment is available. Do not misrepresent manual records as downloaded KSeF invoices. Verify every depicted feature exists in the exact distributed build.

## Publication gates

- [x] Polish listing copy and screenshot specification prepared.
- [ ] Capture six actual screens and inspect all images.
- [ ] Verify current Console locale and existing assets; replace obsolete hosted-product copy.
- [ ] Preview listing and verify no unsupported claims.
- [ ] Submit listing changes for review without modifying Alpha bundles or production access.

Apple App Store publication is outside this Android release scope; review iOS-specific build and declarations separately if needed.
