import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const out = 'videos/fluxychat-redesign/assets';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
await page.goto('http://localhost:3000/', { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(4800);
await page.evaluate(() => {
  document.querySelectorAll('[class*="intro"]').forEach((el) => el.remove());
  document.querySelectorAll('[class*="cookieBanner"]').forEach((el) => { el.style.display = 'none'; });
  document.querySelectorAll('[class*="cursorRing"], [class*="cursorDot"]').forEach((el) => { el.style.display = 'none'; });
  document.querySelectorAll('header').forEach((el) => { el.style.display = 'none'; });
});
await page.waitForTimeout(300);
await page.locator('section[class*="hero"]').first().screenshot({ path: path.join(out, 'hero-light-clean.png') });
await page.screenshot({ path: path.join(out, 'landing-light-clean.png') });

await page.evaluate(() => {
  const vars = {
    '--ground': '#101210', '--panel': '#171a17', '--ink': '#f0f0eb', '--ink-2': '#a3a59f',
    '--rule': 'rgba(240,240,235,0.16)', '--accent': '#4fd486', '--brand': '#ff7a2f', '--brand-text': '#ffad7d',
  };
  document.documentElement.classList.add('dark');
  document.documentElement.style.colorScheme = 'dark';
  document.body.style.background = '#101210';
  const nodes = document.querySelectorAll('[class*="landing-c-module"][class*="__root"], header[class*="landing-c-module"], [class*="landing-c-module"][class*="themeable"]');
  for (const el of nodes) for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
});
await page.waitForTimeout(400);
await page.locator('section[class*="hero"]').first().screenshot({ path: path.join(out, 'hero-dark-clean.png') });
await page.screenshot({ path: path.join(out, 'landing-dark-clean.png') });
await browser.close();
console.log('done');
