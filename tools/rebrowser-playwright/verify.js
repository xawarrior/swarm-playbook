// node verify.js —— 需先 npm i rebrowser-playwright && npx rebrowser-playwright install chromium
const { chromium } = require('rebrowser-playwright');
(async () => {
  const b = await chromium.launch({ headless: true });
  const p = await b.newPage();
  await p.goto('about:blank');
  console.log(await p.evaluate(() => ({ webdriver: navigator.webdriver, ua: navigator.userAgent })));
  await b.close();
})();
