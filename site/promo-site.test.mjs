import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const out = new URL('dist/promo-site/', root);
test('generated public site has no server dependency and serves all local assets', async () => {
 const html = await readFile(new URL('index.html',out),'utf8');
 assert.match(html, /rel="canonical" href="https:\/\/ryczalt-it\.smart-box\.workers\.dev\//);
 assert.match(html, /rel="icon" type="image\/svg\+xml" href="\/favicon\.svg"/);
 assert.match(html, /<meta name="description" content="[^"]+">/);
 assert.match(html, /<meta property="og:title" content="[^"]+">/);
 assert.match(html, /<meta property="og:description" content="[^"]+">/);
 const structuredData = html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/);
 assert.equal(JSON.parse(structuredData[1]).url, 'https://ryczalt-it.smart-box.workers.dev/');
 assert.match(html, /id="it-months"/);
 assert.match(html, /id="aplikacja"/);
 assert.match(html, /id="beta"/);
 assert.match(html, /To zamknięta wersja testowa, nie publiczne wydanie produkcyjne/);
 assert.match(html, /href="https:\/\/groups\.google\.com\/g\/smart-box-beta-testers"/);
 assert.match(html, /href="https:\/\/play\.google\.com\/apps\/testing\/pl\.investory\.accounting"/);
 assert.match(html, /href="https:\/\/play\.google\.com\/store\/apps\/details\?id=pl\.investory\.accounting"/);
 assert.doesNotMatch(html, /play\.google\.com[^"]*pl\.ryczalt\.rental/);
 assert.doesNotMatch(html, /\bth:|\$\{|@\{|href="\/login"|href="\/ryczalt-it"|(?:DB_PASSWORD|APP_KSEF_TOKEN|RYCZALT_INTEGRATION_MASTER_KEY)/);
 for (const [,path] of html.matchAll(/(?:href|src)="(\/[a-z][^"]*\.(?:css|js))"/g)) await readFile(new URL(path.slice(1),out));
 for (const path of ['favicon.svg','css/tokens.css','css/rental-landing.css','css/it-calculator.css','js/it-calculator.js','js/it-calculator-ui.js']) {
  assert.equal(await readFile(new URL(path,out),'utf8'),await readFile(new URL('apps/customer-web/src/main/resources/static/'+path,root),'utf8'));
 }
 assert.deepEqual((await readdir(out)).sort(),['css','favicon.svg','index.html','js','privacy','revision.txt','robots.txt','sitemap.xml']);
 assert.equal((await readFile(new URL('revision.txt',out),'utf8')).trim(),execFileSync('git',['rev-parse','HEAD'],{cwd:new URL('../',import.meta.url),encoding:'utf8'}).trim());
 assert.match(await readFile(new URL('robots.txt',out),'utf8'), /Sitemap: https:\/\/ryczalt-it\.smart-box\.workers\.dev\/sitemap.xml/);
 assert.match(await readFile(new URL('sitemap.xml',out),'utf8'), /<loc>https:\/\/ryczalt-it\.smart-box\.workers\.dev\/<\/loc>/);
});

test('analytics is limited to the public site and excludes shared scenarios', async () => {
 const html = await readFile(new URL('index.html',out),'utf8');
 const source = await readFile(new URL('apps/customer-web/src/main/resources/templates/ryczalt-it.html',root),'utf8');
 assert.doesNotMatch(source, /cloudflareinsights|data-cf-beacon/);
 const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(match => match[1].includes('cloudflareinsights'))[1];
 for (const hash of ['', '#aplikacja', '#beta', '#it-v1=demo']) {
  const elements = [];
  runInNewContext(script, {
   location: { hash },
   document: {
    createElement(tag) { return { tag, setAttribute(name,value) { this[name] = value; } }; },
    body: { appendChild(element) { elements.push(element); } }
   }
  });
  assert.equal(elements.length, hash.startsWith('#it-v1=') ? 0 : 1);
  if (elements.length) {
   assert.equal(elements[0].src, 'https://static.cloudflareinsights.com/beacon.min.js');
   assert.equal(elements[0].type, 'module');
   assert.deepEqual(JSON.parse(elements[0]['data-cf-beacon']), {token:'bf0d1f6512b04960bc1e4574780ace73',spa:false});
  }
 }
});


test('standalone app privacy policy is served without calculator analytics', async () => {
 const html = await readFile(new URL('index.html',out),'utf8');
 const policy = await readFile(new URL('privacy/index.html',out),'utf8');
 assert.match(html, /href="\/privacy\//);
 assert.equal(policy, await readFile(new URL('docs/google-play/privacy-policy.html',root),'utf8'));
 assert.match(policy, /<title>Polityka prywatności · Ryczałt IT<\/title>/);
 assert.doesNotMatch(policy, /cloudflareinsights|data-cf-beacon|beta-events\.js|<script\b/i);
 assert.match(policy, /pl\.investory\.accounting/);
 assert.match(policy, /Wykaz podatników VAT/);
 assert.match(policy, /Krajowy System e-Faktur/);
 assert.match(policy, /Narodowy Bank Polski/);
 assert.match(policy, /HTTPS/);
 assert.match(policy, /Usuń lokalny profil/);
 assert.match(policy, /nie jest szyfrowany/);
 assert.match(policy, /mailto:alex\.kotik\.net@gmail\.com/);
 assert.doesNotMatch(policy, /pl\.ryczalt\.rental/);
});
