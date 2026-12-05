# Ryczałt IT public calculator

Existing target: https://ryczalt-it.smart-box.workers.dev/ (Worker name `ryczalt-it`).
Like the rental Ryczałt companion, this is a static, browser-only promotional site, not the authenticated web app or mobile backend.

## Build and preview

From the repository root with Node.js 24 and npm:

```bash
npm ci
npm run test:promo
npm run preview:promo
```

Wrangler is pinned to `4.171.0` in the root package manifest and lockfile. The generated directory is `dist/promo-site`, ignored by Git. The build uses the existing customer-web template and copies only the required public CSS and JS assets. It replaces Thymeleaf attributes and canonical metadata, removes authenticated navigation, creates robots.txt and sitemap.xml, and writes the source Git revision to `revision.txt`. A regression test compares that revision with `HEAD`. No Java build, database, API credentials or mobile build is needed. Do not edit generated files; edit the customer-web source. CI installs from the lockfile, validates the calculator and static output, and uploads the deployable artifact without deploying automatically.

## Deploy

After the PR is approved and merged, verify Cloudflare identity and the `ryczalt-it` Worker using Wrangler. Confirm the authenticated account owns the `smart-box` workers.dev subdomain. Inspect existing deployments and any Git integration, record the previous deployment version for rollback, and check for a concurrent automatic deploy before replacing the current Worker with these static assets.

```bash
npm ci
npm run test:promo
npm exec wrangler -- whoami
npm exec wrangler -- deployments list
npm exec wrangler -- deploy --dry-run
npm run deploy:promo
```

If `whoami` reports missing authentication, run `npm exec wrangler -- login` interactively and repeat the identity and deployment checks. Deploy only from the merged `main` revision after reviewing the dry-run output. The deploy output's Worker version and the served `/revision.txt` must match that merged revision.

Never commit Cloudflare credentials. Do not change or deploy the separate rental Worker named `ryczalt`. The commands target the existing IT Worker using root `wrangler.jsonc`.

## Post-deployment checks

- Open the root URL and verify desktop and mobile calculator behavior, both holiday options, monthly totals and shared scenario links.
- Verify HTTP 200 for /, /favicon.svg, /js/it-calculator.js, /js/it-calculator-ui.js, /css/tokens.css, /css/rental-landing.css, /css/it-calculator.css, /robots.txt, /sitemap.xml and /revision.txt.
- Confirm canonical and sitemap use the actual public hostname, `/revision.txt` matches the merged commit, the app promotion does not claim public availability, and private repository files are not served.
- Verify numerical accuracy independently before advertising. The 2026 monthly figures are economic estimates, not statutory payroll/payout timing; Saturday substitute days and vacation depend on the contract.
- If needed, roll back via the existing Worker's deployments dashboard, then verify the public URL again.

The current draft is not overwritten by the CI workflow or this PR.
