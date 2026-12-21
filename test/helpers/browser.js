// Chromium with the bundled card, served over HTTP (the bundle uses import.meta.url).
// Needs Playwright: npm install --no-save playwright && npx playwright install chromium
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';

const { chromium } = createRequire(import.meta.url)('playwright');
const BUNDLE = readFileSync(new URL('../../byd-battery-box-visualization.js', import.meta.url), 'utf8');

export async function startBrowser() {
  const server = createServer((req, res) => {
    if (req.url === '/card.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' });
      res.end(BUNDLE);
    } else {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<!DOCTYPE html><html><body></body></html>');
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  return {
    // a page with the bundle loaded; page.errors collects uncaught errors
    async page() {
      const page = await browser.newPage();
      page.errors = [];
      page.on('pageerror', (e) => page.errors.push(e.message));
      await page.goto(`${origin}/`);
      await page.addScriptTag({ type: 'module', url: '/card.js' });
      await page.waitForFunction(() => customElements.get('byd-battery-box-visualization'), null, { timeout: 10000 });
      return page;
    },
    async close() {
      await browser.close();
      server.close();
    },
  };
}
