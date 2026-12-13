// 화면 없이 게임을 열어 조작하고 캡처한다. 크롬 확장이나 사람이 필요 없다.
// 사용: node tools/play.mjs <url> <출력폴더> [단계.json]
// game/tools/ 에 복사해서 쓴다 (game/node_modules 의 playwright-core 를 찾아야 하므로).
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const [url, out, stepsFile] = process.argv.slice(2);
if (!url || !out) {
  console.error('사용: node tools/play.mjs <url> <출력폴더> [단계.json]');
  process.exit(2);
}
const plan = stepsFile ? JSON.parse(readFileSync(stepsFile, 'utf8')) : { steps: [{ wait: 1500 }, { shot: 'start' }] };
const { viewport = { width: 1280, height: 720 }, touch = false, steps } = plan;
mkdirSync(out, { recursive: true });

const report = { errors: [], evals: [], shots: [], failedStep: null };
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
try {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch });
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && report.errors.push(`${m.text()} @ ${m.location().url}`));
  page.on('pageerror', (e) => report.errors.push(String(e)));
  page.on('requestfailed', (r) => report.errors.push(`요청 실패: ${r.url()} ${r.failure()?.errorText}`));
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });

  for (const [i, s] of steps.entries()) {
    try {
      if ('wait' in s) await page.waitForTimeout(s.wait);
      else if ('waitFor' in s) await page.waitForFunction(s.waitFor, null, { timeout: s.timeout ?? 20000 });
      else if ('key' in s) {
        await page.keyboard.down(s.key);
        await page.waitForTimeout(s.hold ?? 50);
        await page.keyboard.up(s.key);
      } else if ('click' in s) await page.click(s.click, { timeout: 5000 });
      else if ('eval' in s) report.evals.push({ step: i, value: await page.evaluate(s.eval) });
      else if ('shot' in s) {
        const file = join(out, `${s.shot}.png`);
        await page.screenshot({ path: file });
        report.shots.push(file);
      } else throw new Error('모르는 단계');
    } catch (e) {
      report.failedStep = { step: i, spec: s, error: String(e).split('\n')[0] };
      await page.screenshot({ path: join(out, 'failed.png') }).catch(() => {});
      break;
    }
  }
} finally {
  await browser.close();
}
console.log(JSON.stringify(report, null, 2));
process.exit(report.failedStep || report.errors.length ? 1 : 0);
