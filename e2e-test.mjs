import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PORT = '4174';
const viteCli = fileURLToPath(new URL('./node_modules/vite/bin/vite.js', import.meta.url));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn(process.execPath, [viteCli, 'preview', '--port', PORT, '--strictPort'], {
  cwd: process.cwd(),
  stdio: 'ignore',
});

(async () => {
  // wait for server
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://localhost:${PORT}/`);
      if (res.ok) break;
    } catch {}
    await sleep(300);
  }

  const chineseLocaleResponse = await fetch(`http://localhost:${PORT}/zh-cn/`);
  if (!chineseLocaleResponse.ok) {
    throw new Error(`Expected /zh-cn/ to load, got ${chineseLocaleResponse.status}`);
  }
  for (const route of ['/zh-cn/svg-to-jpg/', '/zh-cn/svg-to-png/']) {
    const response = await fetch(`http://localhost:${PORT}${route}`);
    if (!response.ok) throw new Error(`Expected ${route} to load, got ${response.status}`);
  }

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage();

  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const location = msg.location();
      // Analytics requests may be blocked in CI; they do not affect app behavior.
      if (/^https:\/\/(?:stats\.g\.doubleclick\.net|www\.google-analytics\.com|www\.googletagmanager\.com)\//.test(location.url)) {
        return;
      }
      errors.push(location.url ? `${msg.text()} (${location.url})` : msg.text());
    }
  });
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'domcontentloaded' });

  // Use the built-in raster fixture so the smoke test is self-contained.
  await page.click('.dropzone-example button');

  // Wait for the Download button to become enabled (= svgString is set).
  await page.waitForSelector('.preview button.btn-primary:not([disabled])', { timeout: 45000 });

  const initialControls = await page.evaluate(() => ({
    advancedExpanded: document.querySelector('.advanced-toggle')?.getAttribute('aria-expanded'),
    hasAdvancedContent: document.querySelector('.advanced-content') !== null,
    hasQuickSection: document.querySelector('.quick-section') !== null,
    hasSmartBanner: document.querySelector('.smart-banner') !== null,
    quickLabels: [...document.querySelectorAll('.quick-section .field-label')].map((el) =>
      el.textContent?.trim(),
    ),
    selectedPreset: document.querySelector('.preset-btn[aria-pressed="true"]')?.textContent?.trim(),
    presetDescription: document.querySelector('.preset-description')?.textContent?.trim(),
  }));

  // Quick tune works directly without opening Expert parameters.
  await page.getByRole('button', { name: '16', exact: true }).click();
  const quickAdjusted = await page.evaluate(() => ({
    hasAdjustedBadge: document.querySelector('.preset-adjusted') !== null,
    hasResetButton: document.querySelector('.preset-reset') !== null,
  }));
  await page.locator('.preset-reset').click();

  // Expert parameters start collapsed and can be opened from the keyboard.
  await page.locator('.advanced-toggle').focus();
  await page.keyboard.press('Enter');
  const openedControls = await page.evaluate(() => ({
    advancedExpanded: document.querySelector('.advanced-toggle')?.getAttribute('aria-expanded'),
    hasAdvancedContent: document.querySelector('.advanced-content') !== null,
  }));

  // Tier 2 & Tier 3 conditional controls adapt cleanly for B&W, Smooth regions (Watershed), Poster, and Pixel presets.
  await page.getByRole('button', { name: 'B&W Line Art', exact: true }).click();
  const binaryQuickLabels = await page.locator('.quick-section .field-label').allTextContents();
  const binaryExpertLabels = await page.locator('.advanced-content .field-label').allTextContents();
  await page.getByRole('button', { name: 'Anti-shadow', exact: true }).click();
  const adaptiveQuickLabels = await page.locator('.quick-section .field-label').allTextContents();
  const adaptiveExpertLabels = await page.locator('.advanced-content .field-label').allTextContents();

  // Smooth regions (Watershed) exposes Region detail & hides Color precision / Gradient step.
  await page.getByRole('button', { name: 'Smooth regions', exact: true }).click();
  const watershedExpertLabels = await page.locator('.advanced-content .field-label').allTextContents();
  await page.getByRole('button', { name: 'Cutout', exact: true }).click();
  await page.getByRole('button', { name: 'Compact', exact: true }).click();
  await page.waitForTimeout(350);
  await page.waitForFunction(
    () => !document.querySelector('.preview-overlay') && !document.querySelector('.preview-progress-inline'),
    null,
    { timeout: 45000 },
  );
  const watershedCutoutPaths = await page.evaluate(
    () => document.getElementById('vt-svg')?.querySelectorAll('path').length ?? 0,
  );

  await page.getByRole('button', { name: 'Poster', exact: true }).click();
  const posterColor16Active = await page
    .locator('.quick-section .seg-btn', { hasText: /^16$/ })
    .getAttribute('aria-pressed');

  await page.getByRole('button', { name: 'Pixel Art', exact: true }).click();
  const pixelQuickLabels = await page.locator('.quick-section .field-label').allTextContents();
  const pixelExpertLabels = await page.locator('.advanced-content .field-label').allTextContents();

  // A manual adjustment keeps the last preset selected and can be fully reset.
  await page.getByRole('button', { name: 'Photo', exact: true }).click();
  const speckleSlider = page.locator('.quick-section input.slider').first();
  const photoSpeckle = await speckleSlider.inputValue();
  await speckleSlider.fill('11');
  const adjustedControls = await page.evaluate(() => ({
    hasAdjustedBadge: document.querySelector('.preset-adjusted') !== null,
    hasResetButton: document.querySelector('.preset-reset') !== null,
    selectedPreset: document.querySelector('.preset-btn[aria-pressed="true"]')?.textContent?.trim(),
  }));
  await page.locator('.preset-reset').click();
  const resetControls = await page.evaluate(() => ({
    hasAdjustedBadge: document.querySelector('.preset-adjusted') !== null,
    speckle: document.querySelector('.quick-section input.slider')?.value,
    selectedPreset: document.querySelector('.preset-btn[aria-pressed="true"]')?.textContent?.trim(),
  }));

  // Collapsing only hides Tier 3; reopening shows the restored photo config.
  await page.locator('.advanced-toggle').focus();
  await page.keyboard.press('Space');
  const collapsedAgain = await page.evaluate(() => ({
    advancedExpanded: document.querySelector('.advanced-toggle')?.getAttribute('aria-expanded'),
    hasAdvancedContent: document.querySelector('.advanced-content') !== null,
  }));
  await page.locator('.advanced-toggle').focus();
  await page.keyboard.press('Enter');
  const reopenedSpeckle = await speckleSlider.inputValue();

  // Let the final debounced conversion finish before inspecting the SVG.
  await page.waitForTimeout(350);
  await page.waitForFunction(
    () => !document.querySelector('.preview-overlay') && !document.querySelector('.preview-progress-inline'),
    null,
    { timeout: 45000 },
  );

  // Test Smart Preset Recommendation + One-Click Shrink on a synthetic photo image.
  await page.getByRole('button', { name: 'Recommended', exact: true }).click();
  await page.locator('.quick-section input.slider').first().fill('0');
  await page.waitForTimeout(350);
  await page.waitForFunction(
    () => !document.querySelector('.preview-overlay') && !document.querySelector('.preview-progress-inline'),
    null,
    { timeout: 45000 },
  );

  const syntheticPhotoBytes = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 240;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(c.width, c.height);
    for (let y = 0; y < c.height; y++) {
      for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4;
        const n = ((x * 37 + y * 53) ^ (x * y)) & 31;
        img.data[i] = Math.min(255, Math.round((x / c.width) * 210) + n);
        img.data[i + 1] = Math.min(255, Math.round((y / c.height) * 200) + (n >> 1));
        img.data[i + 2] = Math.min(255, 180 - Math.round((x / c.width) * 120) + n);
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });

  await page.locator('.preview input[type="file"]').setInputFiles({
    name: 'synthetic-photo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(syntheticPhotoBytes),
  });
  await page.waitForTimeout(450);
  await page.waitForFunction(
    () => !document.querySelector('.preview-overlay') && !document.querySelector('.preview-progress-inline'),
    null,
    { timeout: 45000 },
  );

  const smartAndBeforeShrink = await page.evaluate(() => ({
    hasSmartBanner: document.querySelector('.smart-banner') !== null,
    smartTarget: document.querySelector('.smart-target')?.textContent?.trim(),
    hasShrinkBtn:
      document.querySelector('.btn-shrink-inline, .btn-shrink-warn') !== null,
    pathsBefore: document.getElementById('vt-svg')?.querySelectorAll('path').length ?? 0,
  }));

  await page.locator('.btn-shrink-inline, .btn-shrink-warn').first().click();
  await page.waitForTimeout(450);
  await page.waitForFunction(
    () => !document.querySelector('.preview-overlay') && !document.querySelector('.preview-progress-inline'),
    null,
    { timeout: 45000 },
  );

  const afterShrink = await page.evaluate(() => ({
    pathsAfter: document.getElementById('vt-svg')?.querySelectorAll('path').length ?? 0,
    hasSavedText: document.querySelector('.preview-meta-saved')?.textContent?.trim() ?? null,
    hasUndoBtn: document.querySelector('.btn-shrink-undo') !== null,
  }));

  await page.locator('.btn-shrink-undo').click();
  await page.waitForTimeout(450);
  await page.waitForFunction(
    () => !document.querySelector('.preview-overlay') && !document.querySelector('.preview-progress-inline'),
    null,
    { timeout: 45000 },
  );
  const pathsAfterUndo = await page.evaluate(
    () => document.getElementById('vt-svg')?.querySelectorAll('path').length ?? 0,
  );

  await page.locator('.smart-apply').click();
  await page.waitForTimeout(450);
  await page.waitForFunction(
    () => !document.querySelector('.preview-overlay') && !document.querySelector('.preview-progress-inline'),
    null,
    { timeout: 45000 },
  );
  const afterSmartApply = await page.evaluate(() => ({
    hasSmartBanner: document.querySelector('.smart-banner') !== null,
    selectedPreset: document.querySelector('.preset-btn[aria-pressed="true"]')?.textContent?.trim(),
  }));

  const controlsOk =
    initialControls.advancedExpanded === 'false'
    && !initialControls.hasAdvancedContent
    && initialControls.hasQuickSection
    && !initialControls.hasSmartBanner
    && initialControls.quickLabels.includes('Color limit')
    && initialControls.quickLabels.includes('Noise cleanup')
    && initialControls.quickLabels.includes('Edge style')
    && initialControls.quickLabels.includes('Layer structure')
    && initialControls.selectedPreset === 'Recommended'
    && initialControls.presetDescription?.includes('Balanced for most icons')
    && quickAdjusted.hasAdjustedBadge
    && quickAdjusted.hasResetButton
    && openedControls.advancedExpanded === 'true'
    && openedControls.hasAdvancedContent
    && binaryQuickLabels.includes('Lighting mode')
    && binaryQuickLabels.includes('Black threshold')
    && binaryQuickLabels.includes('Noise cleanup')
    && !binaryQuickLabels.includes('Layer structure')
    && binaryExpertLabels.includes('Path mode')
    && binaryExpertLabels.includes('SVG optimization')
    && binaryExpertLabels.includes('Path precision')
    && !binaryExpertLabels.includes('Color precision')
    && adaptiveQuickLabels.includes('Line sensitivity')
    && !adaptiveQuickLabels.includes('Black threshold')
    && adaptiveExpertLabels.includes('Adaptive window')
    && watershedExpertLabels.includes('Region detail')
    && watershedExpertLabels.includes('Exact max colors')
    && watershedExpertLabels.includes('Curve simplify')
    && !watershedExpertLabels.includes('Color precision')
    && !watershedExpertLabels.includes('Gradient step')
    && watershedCutoutPaths > 0
    && posterColor16Active === 'true'
    && !pixelQuickLabels.includes('Edge style')
    && pixelExpertLabels.includes('Path mode')
    && pixelExpertLabels.includes('Path precision')
    && !pixelExpertLabels.includes('Corner threshold')
    && adjustedControls.hasAdjustedBadge
    && adjustedControls.hasResetButton
    && adjustedControls.selectedPreset === 'Photo'
    && photoSpeckle === '8'
    && !resetControls.hasAdjustedBadge
    && resetControls.speckle === '8'
    && resetControls.selectedPreset === 'Photo'
    && collapsedAgain.advancedExpanded === 'false'
    && !collapsedAgain.hasAdvancedContent
    && reopenedSpeckle === '8'
    && smartAndBeforeShrink.hasSmartBanner
    && smartAndBeforeShrink.smartTarget === 'Photo'
    && smartAndBeforeShrink.hasShrinkBtn
    && afterShrink.pathsAfter < smartAndBeforeShrink.pathsBefore
    && afterShrink.hasUndoBtn
    && pathsAfterUndo === smartAndBeforeShrink.pathsBefore
    && !afterSmartApply.hasSmartBanner
    && afterSmartApply.selectedPreset === 'Photo';

  const result = await page.evaluate(() => {
    const svg = document.getElementById('vt-svg');
    return {
      pathCount: svg ? svg.querySelectorAll('path').length : 0,
      hasViewBox: svg ? svg.getAttribute('viewBox') : null,
      outerSnippet: svg ? svg.outerHTML.slice(0, 240) : null,
      meta: document.querySelector('.preview-meta')?.textContent?.trim() ?? null,
      documentLang: document.documentElement.lang,
      hasLanguageSwitch: document.querySelector('.lang-switch') !== null,
    };
  });

  const ok =
    result.pathCount > 10
    && controlsOk
    && result.documentLang === 'en'
    && result.hasLanguageSwitch
    && errors.length === 0;

  await page.screenshot({ path: 'e2e-screenshot.png', fullPage: false });

  await page.goto(`http://localhost:${PORT}/zh-cn/`, { waitUntil: 'domcontentloaded' });
  const chineseResult = await page.evaluate(() => ({
    documentLang: document.documentElement.lang,
    title: document.title,
    heading: document.querySelector('h1')?.textContent?.trim() ?? null,
    currentLanguage: document.querySelector('.lang-switch > span')?.textContent?.trim() ?? null,
    languageLinks: [...document.querySelectorAll('.language-menu-popover a')].map((link) => ({
      label: link.textContent?.replace('✓', '').trim() ?? '',
      href: link.getAttribute('href'),
    })),
    canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? null,
  }));
  await page.click('.dropzone-example button');
  await page.waitForSelector('.preview button.btn-primary:not([disabled])', { timeout: 45000 });
  const chineseWorkspace = await page.evaluate(() => ({
    quickLabels: [...document.querySelectorAll('.quick-section .field-label')].map((el) =>
      el.textContent?.trim(),
    ),
    expertToggle: document.querySelector('.advanced-toggle strong')?.textContent?.trim() ?? null,
  }));
  const chineseOk =
    chineseResult.documentLang === 'zh-CN'
    && chineseResult.heading?.includes('免费 SVG 转换器')
    && chineseResult.currentLanguage === '简体中文'
    && chineseResult.languageLinks.some((link) => link.label === 'English' && link.href === '/')
    && chineseResult.canonical?.endsWith('/zh-cn/')
    && chineseWorkspace.quickLabels.includes('颜色数量')
    && chineseWorkspace.quickLabels.includes('清理杂点')
    && chineseWorkspace.quickLabels.includes('边缘风格')
    && chineseWorkspace.quickLabels.includes('图层结构')
    && chineseWorkspace.expertToggle === '3. 专家参数';

  const chineseTools = [];
  for (const tool of ['svg-to-jpg', 'svg-to-png']) {
    await page.goto(`http://localhost:${PORT}/zh-cn/${tool}/`, { waitUntil: 'domcontentloaded' });
    chineseTools.push(await page.evaluate(() => ({
      documentLang: document.documentElement.lang,
      title: document.title,
      heading: document.querySelector('h1')?.textContent?.trim() ?? null,
      currentLanguage: document.querySelector('.lang-switch > span')?.textContent?.trim() ?? null,
      englishHref: [...document.querySelectorAll('.language-menu-popover a')]
        .find((link) => link.getAttribute('lang') === 'en')
        ?.getAttribute('href') ?? null,
      canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? null,
    })));
  }
  const chineseToolsOk =
    chineseTools[0]?.documentLang === 'zh-CN'
    && chineseTools[0]?.heading?.includes('SVG 转 JPG 转换器')
    && chineseTools[0]?.currentLanguage === '简体中文'
    && chineseTools[0]?.englishHref === '/svg-to-jpg/'
    && chineseTools[0]?.canonical?.endsWith('/zh-cn/svg-to-jpg/')
    && chineseTools[1]?.documentLang === 'zh-CN'
    && chineseTools[1]?.heading?.includes('SVG 转 PNG 转换器')
    && chineseTools[1]?.currentLanguage === '简体中文'
    && chineseTools[1]?.englishHref === '/svg-to-png/'
    && chineseTools[1]?.canonical?.endsWith('/zh-cn/svg-to-png/');

  console.log(JSON.stringify({
    ok: ok && chineseOk && chineseToolsOk,
    english: result,
    controls: {
      ok: controlsOk,
      initial: initialControls,
      opened: openedControls,
      adjusted: adjustedControls,
      reset: resetControls,
      collapsedAgain,
      smartAndBeforeShrink,
      afterShrink,
      pathsAfterUndo,
      afterSmartApply,
    },
    chinese: chineseResult,
    chineseWorkspace,
    chineseTools,
    consoleErrors: errors,
  }, null, 2));

  await browser.close();
  server.kill();
  process.exit(ok && chineseOk && chineseToolsOk ? 0 : 1);
})().catch((e) => {
  console.error('TEST FAILED:', e);
  server.kill();
  process.exit(1);
});
