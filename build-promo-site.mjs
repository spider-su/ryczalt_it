import { readFile, writeFile, mkdir, copyFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
const source = join(root, 'apps/customer-web/src/main/resources');
const out = join(root, 'dist/promo-site');
const origin = 'https://ryczalt-it.smart-box.workers.dev';
let html = await readFile(join(source, 'templates/ryczalt-it.html'), 'utf8');
function replaceOnce(before, after) {
  if (html.split(before).length !== 2) throw new Error('Template changed: ' + before);
  html = html.replace(before, after);
}
replaceOnce(' xmlns:th="http://www.thymeleaf.org"', '');
replaceOnce('<link rel="canonical" th:if="${!canonicalUrl.isBlank()}" th:href="${canonicalUrl}">', '<link rel="canonical" href="' + origin + '/"><meta property="og:url" content="' + origin + '/">');
replaceOnce('<script type="application/ld+json" th:utext="${structuredData}"></script>', '<script type="application/ld+json">' + JSON.stringify({"@context":"https://schema.org","@type":"WebPage",name:"Kalkulator B2B vs UoP 2026–2027 dla IT",url:origin+"/",inLanguage:"pl"}) + '</script>');
replaceOnce(' · <a href="/login">Logowanie</a>', '');
replaceOnce('<a href="/login">Istniejący profil księgowy</a>', '');
html = html.replaceAll('href="/ryczalt-it"', 'href="/"').replace(/th:(href|src)="@\{([^}]+)\}"/g, '$1="$2"');
replaceOnce('</footer>', '<p><a href="/privacy/">Polityka prywatności aplikacji Ryczałt IT</a></p><p>Strona korzysta z Cloudflare Web Analytics do pomiaru wizyt i wydajności oraz anonimowego licznika kliknięć w linki testów. Kwoty nie są wysyłane do analityki; linki ze scenariuszem są pomijane.</p></footer>');
replaceOnce('href="https://groups.google.com/g/smart-box-beta-testers"', 'href="https://groups.google.com/g/smart-box-beta-testers" data-beta-event="group"');
replaceOnce('href="https://play.google.com/apps/testing/pl.investory.accounting"', 'href="https://play.google.com/apps/testing/pl.investory.accounting" data-beta-event="play"');
replaceOnce('</body>', '<script defer src="/js/beta-events.js"></script></body>');
// Only the public promotional site gets analytics, never the customer-web template.
replaceOnce('</body>', `<script>
  // Shared calculator scenarios contain financial inputs in the URL fragment.
  // Never load analytics on a shared scenario URL; disable soft-navigation tracking.
  if (!location.hash.startsWith('#it-v1=')) {
    const beacon = document.createElement('script');
    beacon.type = 'module';
    beacon.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    beacon.setAttribute('data-cf-beacon', '{"token": "bf0d1f6512b04960bc1e4574780ace73", "spa": false}');
    document.body.appendChild(beacon);
  }
</script>
</body>`);
if (/\bth:|\$\{|@\{|href="\/login"/.test(html)) throw new Error('Unresolved server template');
await rm(out, {recursive:true,force:true});
await mkdir(join(out,'css'), {recursive:true});
await mkdir(join(out,'js'), {recursive:true});
// Keep the app-specific policy separate from the calculator and analytics.
await mkdir(join(out,'privacy'), {recursive:true});
await copyFile(join(root,'docs/google-play/privacy-policy.html'), join(out,'privacy/index.html'));
for (const asset of ['css/tokens.css','css/rental-landing.css','css/it-calculator.css','js/it-calculator.js','js/it-calculator-ui.js']) {
  await copyFile(join(source,'static',asset), join(out,asset));
}
await copyFile(join(root,'workers/beta-events-client.js'), join(out,'js/beta-events.js'));
await copyFile(join(source,'static/favicon.svg'), join(out,'favicon.svg'));
await writeFile(join(out,'index.html'), html);
await writeFile(join(out,'robots.txt'), 'User-agent: *\nAllow: /\nSitemap: '+origin+'/sitemap.xml\n');
await writeFile(join(out,'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>'+origin+'/</loc></url></urlset>\n');
const revision = execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim();
if (!/^[0-9a-f]{40}$/.test(revision)) throw new Error('Unable to identify source revision');
await writeFile(join(out,'revision.txt'), revision+'\n');
console.log('Prepared '+out);
