# CLAUDE.md

Repository guidance for coding agents working on SVGlo.

## Project overview

SVGlo is a multilingual image-to-SVG converter built with React 18, Vite 5,
TypeScript, and visioncortex VTracer.

- The production output is a static site in `dist/`.
- Image decoding and vectorization run locally in the browser.
- Images are never uploaded to an application server.
- The converter still requires JavaScript, Canvas, and WebAssembly; “static”
  refers to hosting, not a JavaScript-free application.
- The VTracer WebAssembly package is vendored in
  `vendor/vtracer-wasm-pkg/`, so normal installs and builds do not require
  Rust.

## Commands

```sh
npm install
npm run dev          # development server, normally http://localhost:5173
npm run typecheck    # TypeScript validation
npm run build        # production build → dist/
npm run preview      # serve the production build locally
```

There is no unit-test runner or lint script.

Run the end-to-end smoke test after building:

```sh
npm run build
node e2e-test.mjs
```

The smoke test starts a preview server on port 4174, opens the system Google
Chrome through Playwright, converts the built-in example image, verifies the
English and Simplified Chinese routes, and asserts that SVG paths were
generated. It requires Google Chrome to be installed.

## Architecture

```text
Static host
  └─ English and Simplified Chinese HTML + JS + CSS + WASM
       └─ browser
            ├─ select, drop, or paste a local raster image
            ├─ decode it into a hidden canvas
            ├─ VTracer writes paths into the working SVG
            └─ serialize the SVG for download or clipboard copy
```

There is no React Router and no backend API. The UI has two states:

- Landing view: hero, local-image dropzone, and long-form article.
- Workspace view: `ControlPanel` and `PreviewPane`.

### Conversion pipeline

1. `src/App.tsx` owns the image object URL, dimensions, converter config, and
   preview state. It paints a newly selected image onto the canvas and
   debounces config-triggered reconversion by 300 ms.
2. `src/hooks/useVTracer.ts` wraps conversion in React state. Its monotonic
   sequence ID ensures a newer run supersedes any in-flight run.
3. `src/lib/vtracer.ts` and `src/lib/vtracer.worker.ts` bridge to WebAssembly
   via a module Web Worker (`VTracerSession`), caching segmentation and
   watershed hierarchy across parameter tweaks and syncing the serialized SVG
   paths back into `vt-svg`.
4. `src/components/PreviewPane.tsx` keeps the working canvas and SVG mounted.

### DOM ownership constraint

The working elements keep the IDs `vt-canvas` and `vt-svg` (used as the pixel
source and synchronized SVG DOM surface). Do not render React children into
`vt-svg`, and do not key or remount the canvas or SVG when settings change.

### Parameter mapping

`toWorkerOptions()` in `src/lib/vtracer.ts` passes UI values in `vtracer` 1.0
native units (`filter_speckle` side length, `color_precision` 1..8 significant
bits, `corner_threshold` / `splice_threshold` in degrees). `vtracer::Config`
performs internal unit conversions (squaring speckle area, `8 - precision`,
degree-to-radian). When `max_colors` or `simplify` is `0`, it is omitted so
the corresponding stage stays disabled.

Presets in `src/lib/presets.ts` contain IDs and converter configs. Their names
and descriptions come from the typed English catalog under `src/i18n/`.

`DEFAULT_CONFIG` mirrors the visioncortex.org/vtracer demo defaults so the same
image traces the same way in both tools with no parameter changes
(`simplify: 0.5`, `binary_adaptive_window: 64`). Keep them aligned when the
upstream demo's defaults change.

## Localized content and SEO

| File | Responsibility |
|---|---|
| `src/i18n/en.ts` | Typed English UI copy |
| `src/i18n/zhCN.ts` | Typed Simplified Chinese UI copy |
| `src/i18n/types.ts` | Copy schema and dot-path message keys |
| `src/i18n/index.ts` | Path-based locale selection, typed `t()` lookup, and content exports |
| `src/i18n/article.ts` | English article and FAQ content |
| `src/i18n/article.zhCN.ts` | Simplified Chinese article and FAQ content |
| `src/i18n/legal.ts` | About, contact, privacy, and terms copy in both languages |
| `src/components/LegalPage.tsx` | Shared layout for the trust pages |
| `src/components/ConsentBanner.tsx` | First-visit analytics consent choice |
| `vite-plugin-static-html.ts` | Metadata, JSON-LD, SEO shell, sitemap, robots, ads.txt, static 404 |

English remains the default at `/`. Simplified Chinese is served at `/zh-cn/`,
`/zh-cn/svg-to-jpg/`, and `/zh-cn/svg-to-png/`. The active locale is derived
from the pathname, and the header contains a current-language dropdown that
switches to the matching route in another language.

Trust pages live at `/about/`, `/contact/`, `/privacy/`, and `/terms/`, with
Chinese counterparts under `/zh-cn/`. Their copy is typed in
`src/i18n/legal.ts` and rendered by `src/components/LegalPage.tsx`; the build
plugin emits static HTML for each route. Keep the privacy policy aligned with
the actual data flows (GA4, Cloudflare, AdSense) and keep the footer links real
`<a href>` elements rather than JavaScript-only dialogs.

Analytics consent: `index.html` sets Google Consent Mode defaults (all denied)
before `gtag('config')`, using a stored `svglo-analytics-consent` value.
`src/lib/analyticsConsent.ts` owns the storage key and update calls, and
`ConsentBanner` asks on first visit. The footer's "Cookie settings" control
re-opens the choice. Do not add tracking that fires before consent.

The Vite plugin injects localized metadata and a matching text content shell
into each language entry. Crawlers and browsers without JavaScript therefore
receive meaningful HTML; React replaces that shell when the application mounts.

Expected build output:

```text
dist/
  index.html
  zh-cn/index.html
  zh-cn/svg-to-jpg/index.html
  zh-cn/svg-to-png/index.html
  about/index.html
  contact/index.html
  privacy/index.html
  terms/index.html
  zh-cn/about/index.html
  zh-cn/contact/index.html
  zh-cn/privacy/index.html
  zh-cn/terms/index.html
  404.html
  robots.txt
  sitemap.xml
  assets/
```

`ads.txt` is only generated when `ADSENSE_PUBLISHER_ID` is set (format
`pub-` plus 16 digits). The same env var also injects the `adsbygoogle.js`
site-verification/loader snippet into every page's `<head>`. Without it the
build omits both and deletes any stale `ads.txt`; never hardcode a placeholder
publisher ID.

Unknown paths must remain real 404 responses. Do not add a catch-all SPA
rewrite.

The canonical origin defaults to `https://svglo.com`. Override it for a
different production origin when building:

```sh
SITE_URL=https://preview.example.com npm run build
```

`VITE_SITE_URL` is also supported, but `SITE_URL` is preferred for build
configuration because the value is not used by browser code.

## Vite and WebAssembly constraints

- Keep `optimizeDeps.exclude: ['vtracer-wasm']`; it allows the WASM `?url`
  asset import to resolve correctly.
- Keep `worker.format: 'es'` in `vite.config.ts` so the module Web Worker
  bundles cleanly with code-split/WASM imports.
- Keep the production target at `es2020` unless browser support requirements
  are intentionally changed.
- The vendored WASM package is referenced through the local
  `file:vendor/vtracer-wasm-pkg` dependency.
- Do not add server-side image processing or an upload endpoint unless the
  product architecture is explicitly changed.

## Updating the vendored WASM package

The browser WASM bridge crate lives in `wasm/` and depends on upstream
`vtracer` (`crates/vtracer`). Rebuilding the vendored package requires Rust
with `wasm32-unknown-unknown` and `wasm-pack`:

```sh
wasm-pack build wasm --target web --release --out-dir vendor/vtracer-wasm-pkg
rm -f vendor/vtracer-wasm-pkg/.gitignore
```

After updating the package, run:

```sh
npm install
npm run typecheck
npm run build
node e2e-test.mjs
```

Review the vendored package diff before committing it, especially the generated
JavaScript bindings, TypeScript declarations, `.wasm` binary, and package
metadata.

## Deployment

Any static host can serve `dist/`. For Cloudflare Pages:

| Setting | Value |
|---|---|
| Build command | `npm run build` |
| Output directory | `dist` |
| Root directory | repository root |
| `SITE_URL` | optional; defaults to `https://svglo.com` |

`public/_redirects` intentionally contains no SPA fallback. The generated
`404.html` is the fallback document for hosts that support conventional static
404 pages.

## Completion checklist

For changes that affect UI behavior, conversion, copy, SEO, or build output:

1. Run `npm run typecheck`.
2. Run `npm run build`.
3. Check `git diff --check`.
4. Run `node e2e-test.mjs` when Google Chrome is available.
5. Confirm that unrelated user changes remain untouched.
