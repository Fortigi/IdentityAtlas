// From app/ui after CI demo setup: node scripts/docs-screenshots.mjs
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import setup from '../e2e/global-setup.js';
import teardown from '../e2e/global-teardown.js';
import { TARGET_PATTERNS, selectTargets, compare } from './docs-screenshots.lib.mjs';

const out = 'docs-comparison';
const filter = { rowType: 'principal', orientation: 'rows-as-resources',
  subject: { include: [], exclude: [] }, resource: { include: [], exclude: [] } };
const targets = [
  ['dashboard', TARGET_PATTERNS.dashboard, 'dashboard', page => page.getByRole('tab', { name: 'Overview', exact: true }).waitFor()],
  ['contexts', TARGET_PATTERNS.contexts, 'contexts', page => page.getByRole('button', { name: '+ New', exact: true }).waitFor()],
  ['matrix', TARGET_PATTERNS.matrix, 'matrix?filter=' + encodeURIComponent(JSON.stringify(filter)),
    page => page.locator('table').first().waitFor()],
  ['crawlers', TARGET_PATTERNS.crawlers, 'admin', async page => {
    await page.getByRole('button', { name: /Add Crawler/ }).first().click();
    await page.getByRole('button', { name: /CSV Import/ }).first().waitFor();
  }],
  ['user-detail', TARGET_PATTERNS['user-detail'], 'principals', async page => {
    await page.locator('table tbody a, table tbody [role="link"], table tbody button').filter({ hasText: /[A-Z]/ }).first().click();
    await page.getByRole('tab', { name: /Relationships/i }).click();
    await page.getByTestId('graph-viewport').waitFor();
  }],
];

async function capture(browser, [name,, route, ready]) {
  const baseline = readFileSync('../../docs/assets/screenshots/' + name + '.png');
  const width = baseline.readUInt32BE(16);
  const height = baseline.readUInt32BE(20);
  const scale = width > 2400 ? 2 : 1;
  const page = await browser.newPage({ viewport: { width: width / scale, height: height / scale },
    deviceScaleFactor: scale, locale: 'en-GB', timezoneId: 'UTC', reducedMotion: 'reduce' });
  try {
    page.setDefaultTimeout(15000);
    await page.goto('http://localhost:3001/#' + route);
    await ready(page);
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const current = await page.screenshot({ animations: 'disabled', caret: 'hide' });
    writeFileSync(out + '/' + name + '-before.png', baseline);
    writeFileSync(out + '/' + name + '-current.png', current);

    // Use a clean browser canvas to decode and encode PNGs without another package.
    await page.goto('about:blank');
    await page.addScriptTag({ content: 'window.compare = ' + compare.toString() });
    const [percent, png] = await page.evaluate(async ([images, w, h]) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      const frames = [];
      for (const src of images) {
        const image = new Image();
        image.src = 'data:image/png;base64,' + src;
        await image.decode();
        ctx.drawImage(image, 0, 0);
        frames.push(ctx.getImageData(0, 0, w, h));
      }
      const ratio = window.compare(frames[0].data, frames[1].data);
      ctx.putImageData(frames[1], 0, 0);
      return [ratio, canvas.toDataURL().split(',')[1]];
    }, [[baseline, current].map(img => img.toString('base64')), width, height]);
    writeFileSync(out + '/' + name + '-diff.png', Buffer.from(png, 'base64'));
    const message = name + ': ' + percent.toFixed(2) + '% of pixels changed';
    console.log(percent > 5 ? '::warning::Review the documentation screenshot for ' + message : message);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '- ' + message + '\n');
  } finally {
    await page.close();
  }
}

const files = execFileSync('git', ['diff', '--name-only', 'HEAD^1', 'HEAD'], { encoding: 'utf8' }).split('\n');
const names = selectTargets(files);
const selected = targets.filter(([name]) => names.includes(name));
if (selected.length) {
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  try {
    await setup();
    for (const target of selected) {
      try { await capture(browser, target); }
      catch (error) { console.warn('::warning::Could not compare ' + target[0] + ': ' + error.message.split('\n')[0]); }
    }
  } finally {
    await browser.close();
    await teardown();
  }
}
