# Ryczałt IT public calculator

Existing target: https://ryczalt-it.smart-box.workers.dev/ (Worker name `ryczalt-it`).
Like the rental Ryczałt companion, this is a static, browser-only promotional site, not the authenticated web app or mobile backend.

## Build and preview

From the repository root with Node.js 24:

```bash
node --test apps/customer-web/src/test/js/it-calculator.test.cjs
node build-promo-site.mjs
node --test site/promo-site.test.mjs
npx wrangler@4 dev
```

The generated directory is `dist/promo-site`, ignored by Git. The build uses the existing customer-web template and copies only the required public CSS and JS assets. It replaces Thymeleaf attributes and canonical metadata, removes authenticated navigation, and creates robots.txt and sitemap.xml. No Java build, database, API credentials or mobile build is needed. Do not edit the generated files; edit the customer-web source. CI validates and uploads the static artifact, without deploying automatically.

## Deploy

After the PR is approved and merged, check the existing Worker and its current configuration in the Cloudflare dashboard. Confirm that the logged-in account owns the `smart-box` workers.dev subdomain and that replacing the draft with static assets is intended. Record the current deployment version for rollback. If the Worker is connected to Git, configure that integration to run the same build, or disable conflicting automatic deployments before using the manual deployment.

```bash
git checkout main
git pull --ff-only
node build-promo-site.mjs
node --test site/promo-site.test.mjs
npx wrangler@4 login
npx wrangler@4 whoami
npx wrangler@4 deploy --dry-run
npx wrangler@4 deploy
```

Never commit Cloudflare credentials. Do not change or deploy the separate rental Worker named `ryczalt`. The commands target the existing IT Worker using root `wrangler.jsonc`.

## Post-deployment checks

- Open the root URL and verify desktop and mobile calculator behavior, both holiday options, monthly totals and shared scenario links.
- Verify HTTP 200 for /, /js/it-calculator.js, /js/it-calculator-ui.js, /css/tokens.css, /css/rental-landing.css, /css/it-calculator.css, /robots.txt and /sitemap.xml.
- Confirm canonical and sitemap use the actual public hostname, the app promotion is present, and private repository files are not served.
- Verify numerical accuracy independently before advertising. The 2026 monthly figures are economic estimates, not statutory payroll/payout timing; Saturday substitute days and vacation depend on the contract.
- If needed, roll back via the existing Worker's deployments dashboard, then verify the public URL again.

The current draft is not overwritten by the CI workflow or this PR.
