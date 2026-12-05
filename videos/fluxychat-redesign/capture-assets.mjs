import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const out = 'videos/fluxychat-redesign/assets';
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ headless: true });

async function cleanPage(page) {
  await page.evaluate(() => {
    document.querySelectorAll('[class*="intro"]').forEach((el) => el.remove());
    document.querySelectorAll('[class*="cookieBanner"]').forEach((el) => { el.style.display = 'none'; });
    document.querySelectorAll('[class*="cursorRing"], [class*="cursorDot"]').forEach((el) => { el.style.display = 'none'; });
  });
}

async function makeDark(page) {
  await page.evaluate(() => {
    const vars = {
      '--ground': '#101210',
      '--panel': '#171a17',
      '--ink': '#f0f0eb',
      '--ink-2': '#a3a59f',
      '--rule': 'rgba(240,240,235,0.16)',
      '--accent': '#4fd486',
      '--brand': '#ff7a2f',
      '--brand-text': '#ffad7d',
    };
    document.documentElement.classList.add('dark');
    document.documentElement.style.colorScheme = 'dark';
    document.body.style.background = '#101210';
    const nodes = document.querySelectorAll('[class*="landing-c-module"][class*="__root"], header[class*="landing-c-module"], [class*="landing-c-module"][class*="themeable"]');
    for (const el of nodes) for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
  });
  await page.waitForTimeout(400);
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: false });
}

async function elementShot(page, selector, name) {
  const loc = page.locator(selector).first();
  if (await loc.count()) {
    await loc.screenshot({ path: path.join(out, `${name}.png`) });
  } else {
    console.log(`missing ${selector}`);
  }
}

// 9:16 phone-first capture
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
await page.goto('http://localhost:3000/', { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(4800);
await cleanPage(page);
await page.waitForTimeout(300);
await shot(page, 'landing-light');
await elementShot(page, 'section[aria-label="Live console of four demo rooms"]', 'console-light');
await elementShot(page, 'section[aria-label="Stack"]', 'specs-light');
await elementShot(page, 'section[class*="hero"]', 'hero-light');

await makeDark(page);
await shot(page, 'landing-dark');
await elementShot(page, 'section[aria-label="Live console of four demo rooms"]', 'console-dark');
await elementShot(page, 'section[aria-label="Stack"]', 'specs-dark');
await elementShot(page, 'section[class*="hero"]', 'hero-dark');

// Desktop reference cards
const wide = await browser.newPage({ viewport: { width: 1440, height: 1024 }, deviceScaleFactor: 1 });
await wide.goto('http://localhost:3000/', { waitUntil: 'networkidle', timeout: 60000 });
await wide.waitForTimeout(4800);
await cleanPage(wide);
await wide.waitForTimeout(300);
await wide.screenshot({ path: path.join(out, 'landing-wide-light.png') });
await makeDark(wide);
await wide.screenshot({ path: path.join(out, 'landing-wide-dark.png') });

// Logo: rasterize the real SVG at high resolution on a transparent field.
const logoPage = await browser.newPage({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 1 });
const svg = fs.readFileSync('apps/dashboard/public/fluxychat-logo.svg', 'utf8');
await logoPage.setContent(`<style>html,body{margin:0;background:transparent}svg{width:1000px;height:1000px;display:block}</style>${svg}`);
await logoPage.screenshot({ path: path.join(out, 'logo.png'), omitBackground: true });

await browser.close();
console.log('captured');
