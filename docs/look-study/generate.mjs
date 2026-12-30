/**
 * Plan v2, step E1. Regenerates docs/look-study.html and the plan view's data from the current model:
 *   node docs/look-study/generate.mjs
 * Needs the project's dev dependencies and Playwright's Chromium.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));
const server = await createServer({ root, configFile: false, logLevel: 'error', server: { port: 5199, host: '127.0.0.1' } });
await server.listen();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error(e));
  await page.route('**/blank', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto('http://127.0.0.1:5199/blank');
  const pictures = await page.evaluate(async () => (await import('/docs/look-study/render.ts')).renderAll(380, 2));

  let html = readFileSync(`${root}docs/look-study/page.html`, 'utf8');
  for (const p of pictures) html = html.replaceAll(`{{${p.view}-${p.look}}}`, p.large);
  if (html.includes('{{')) throw new Error('page.html names a picture that was not drawn');
  writeFileSync(`${root}docs/look-study.html`, html);

  const dir = `${root}docs/echoview-v2.views/echo-look`;
  mkdirSync(dir, { recursive: true });
  const images = {};
  for (const p of pictures) (images[p.view] ??= {})[p.look] = p.small;
  const { views, looks } = JSON.parse(readFileSync(`${root}docs/look-study/looks.json`, 'utf8'));
  const { grain } = JSON.parse(readFileSync(`${dir}/data.json`, 'utf8')); // R4's figures, from its test's output
  writeFileSync(`${dir}/data.json`, JSON.stringify({ views, looks, images, grain }, null, 1) + '\n');
  console.log(pictures.map((p) => `${p.view}-${p.look} ${Math.round(p.large.length / 1024)}k/${Math.round(p.small.length / 1024)}k`).join('\n'));
} finally {
  await browser.close();
  await server.close();
}
