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
if (/\bth:|\$\{|@\{|href="\/login"/.test(html)) throw new Error('Unresolved server template');
await rm(out, {recursive:true,force:true});
await mkdir(join(out,'css'), {recursive:true});
await mkdir(join(out,'js'), {recursive:true});
for (const asset of ['css/tokens.css','css/rental-landing.css','css/it-calculator.css','js/it-calculator.js','js/it-calculator-ui.js']) {
  await copyFile(join(source,'static',asset), join(out,asset));
}
await copyFile(join(source,'static/favicon.svg'), join(out,'favicon.svg'));
await writeFile(join(out,'index.html'), html);
await writeFile(join(out,'robots.txt'), 'User-agent: *\nAllow: /\nSitemap: '+origin+'/sitemap.xml\n');
await writeFile(join(out,'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>'+origin+'/</loc></url></urlset>\n');
const revision = execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim();
if (!/^[0-9a-f]{40}$/.test(revision)) throw new Error('Unable to identify source revision');
await writeFile(join(out,'revision.txt'), revision+'\n');
console.log('Prepared '+out);
