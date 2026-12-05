import { chromium } from 'playwright';

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
await page.goto('http://localhost:3000/', { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(4500);

const info = await page.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    if ((cs.position === 'fixed' || cs.position === 'sticky') && cs.display !== 'none' && cs.visibility !== 'hidden') {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        out.push({
          tag: el.tagName,
          cls: el.className?.toString?.().slice(0, 180),
          text: (el.innerText || '').replace(/\s+/g, ' ').slice(0, 180),
          rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
          z: cs.zIndex,
        });
      }
    }
  }
  return {
    title: document.title,
    htmlClass: document.documentElement.className,
    bodyText: document.body.innerText.slice(0, 1200),
    fixed: out,
    hasBeta: document.body.innerText.toLowerCase().includes('beta'),
    hasCookie: document.body.innerText.toLowerCase().includes('cookie'),
  };
});
console.log(JSON.stringify(info, null, 2));
await page.screenshot({ path: 'videos/fluxychat-redesign/probe.png', fullPage: false });
await browser.close();
