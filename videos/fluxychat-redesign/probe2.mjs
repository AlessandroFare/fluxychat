import { chromium } from 'playwright';

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
for (const [name, url] of [['demo', 'http://localhost:3000/demo'], ['pricing', 'http://localhost:3000/pricing']]) {
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(3000);
  const info = await page.evaluate(() => ({
    title: document.title,
    htmlClass: document.documentElement.className,
    text: document.body.innerText.slice(0, 600),
    fixed: [...document.querySelectorAll('*')].filter((el) => {
      const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
      return (cs.position === 'fixed' || cs.position === 'sticky') && r.width > 0 && r.height > 0 && cs.display !== 'none';
    }).map((el) => ({ tag: el.tagName, cls: el.className?.toString?.().slice(0, 120), text: (el.innerText || '').replace(/\s+/g, ' ').slice(0, 120), rect: [Math.round(el.getBoundingClientRect().x), Math.round(el.getBoundingClientRect().y), Math.round(el.getBoundingClientRect().width), Math.round(el.getBoundingClientRect().height)] })).slice(0, 20),
  }));
  console.log(name, JSON.stringify(info, null, 2));
  await page.screenshot({ path: `videos/fluxychat-redesign/probe-${name}.png` });
}
await browser.close();
