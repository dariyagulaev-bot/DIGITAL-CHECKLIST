// iOS launch images (apple-touch-startup-image), rendered from the splash design.
// Run from nadnadav/:  node brand/make-splash.cjs   (uses the pre-installed Playwright Chromium)
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const root = process.cwd();
const mime = p => (p.endsWith('.png') ? 'image/png' : 'font/woff2');
const f = p => `data:${mime(p)};base64,` + fs.readFileSync(path.join(root, p)).toString('base64');
const DEVICES = [[440, 956, 3], [402, 874, 3], [430, 932, 3], [393, 852, 3], [428, 926, 3], [390, 844, 3], [375, 812, 3], [414, 896, 3], [414, 896, 2], [375, 667, 2]];
const html = (w) => `<!doctype html><html dir="rtl"><head><style>
@font-face { font-family: Suez; src: url(${f('node_modules/@fontsource/suez-one/files/suez-one-hebrew-400-normal.woff2')}); }
@font-face { font-family: Heebo; src: url(${f('node_modules/@fontsource/heebo/files/heebo-hebrew-400-normal.woff2')}); }
html,body{margin:0;height:100%}
body{display:grid;place-content:center;justify-items:center;gap:18px;text-align:center;background:radial-gradient(120% 80% at 50% 30%,#F6EEFD 0%,#F2E7FC 38%,#EAF1FB 100%)}
.halo{position:relative;display:grid;place-items:center}
.halo::before{content:'';position:absolute;inset:-18px;border-radius:50%;background:radial-gradient(closest-side,rgba(169,139,221,.32),transparent)}
img{width:${Math.min(Math.round(w * 0.46), 200)}px;height:${Math.min(Math.round(w * 0.46), 200)}px;border-radius:50%;box-shadow:0 26px 60px -24px rgba(62,43,82,.6);position:relative}
.word{font-family:Suez;font-size:48px;line-height:1;color:#3E2B52}
.slogan{font-family:Heebo;font-size:16px;color:#625A6E}
</style></head><body><div class="halo"><img src="${f('public/brand/logo-512.png')}"></div><div class="word">נדנדב</div><div class="slogan">בית אחד. שני אנשים. אחריות משותפת.</div></body></html>`;
(async () => {
  const b = await chromium.launch();
  const links = [];
  for (const [w, h, d] of DEVICES) {
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: d });
    await p.setContent(html(w), { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    const name = `splash-${w * d}x${h * d}.jpg`;
    await p.screenshot({ path: `public/splash/${name}`, type: 'jpeg', quality: 84 });
    links.push(`    <link rel="apple-touch-startup-image" media="(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${d}) and (orientation: portrait)" href="./splash/${name}" />`);
    await p.close();
  }
  await b.close();
  fs.writeFileSync('brand/splash-links.html', links.join('\n') + '\n');
  console.log(links.length, 'launch images');
})();
