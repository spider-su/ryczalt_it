import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const out = new URL('dist/promo-site/', root);
test('generated public site has no server dependency and serves all local assets', async () => {
 const html = await readFile(new URL('index.html',out),'utf8');
 assert.match(html, /rel="canonical" href="https:\/\/ryczalt-it\.smart-box\.workers\.dev\//);
 assert.match(html, /id="it-months"/);
 assert.match(html, /id="aplikacja"/);
 assert.doesNotMatch(html, /\bth:|\$\{|href="\/login"/);
 for (const [,path] of html.matchAll(/(?:href|src)="(\/[a-z][^"]*\.(?:css|js))"/g)) await readFile(new URL(path.slice(1),out));
 for (const path of ['css/tokens.css','css/rental-landing.css','css/it-calculator.css','js/it-calculator.js','js/it-calculator-ui.js']) {
  assert.equal(await readFile(new URL(path,out),'utf8'),await readFile(new URL('apps/customer-web/src/main/resources/static/'+path,root),'utf8'));
 }
 assert.deepEqual((await readdir(out)).sort(),['css','index.html','js','robots.txt','sitemap.xml']);
 assert.match(await readFile(new URL('robots.txt',out),'utf8'), /Sitemap: https:\/\/ryczalt-it\.smart-box\.workers\.dev\/sitemap.xml/);
 assert.match(await readFile(new URL('sitemap.xml',out),'utf8'), /<loc>https:\/\/ryczalt-it\.smart-box\.workers\.dev\/<\/loc>/);
});