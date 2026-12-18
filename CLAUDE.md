# CLAUDE.md

Repository guidance for coding agents working on SVGlo.

## Project overview

SVGlo is an English-first image-to-SVG converter with a Simplified Chinese
landing page, built with React 18, Vite 5, TypeScript, and visioncortex VTracer.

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
English routes and the Simplified Chinese landing page, checks that removed
Chinese subpages return 404, and asserts that SVG paths were generated. It
requires Google Chrome to be installed.

## Architecture

```text
Static host
  └─ English and Simplified Chinese HTML + JS + CSS + WASM
       └─ browser
            ├─ select, drop, or paste a local raster image
            ├─ decode, downscale (>2.5 MP), and trace inside a Web Worker
            ├─ preview the generated SVG (vector, baked bitmap, or deferred for extreme path counts)
            └─ download or copy the serialized SVG directly
```

There is no React Router and no backend API. The UI has two states:

- Landing view: hero, local-image dropzone, and long-form article.
- Workspace view: `ControlPanel` and `PreviewPane`.

### Conversion pipeline

1. `src/App.tsx` owns the image file reference, object URL, dimensions, converter
   config, and preview state, debouncing config-triggered reconversion (`280 ms`
   for segmentation changes, `120 ms` for curve/palette/output changes).
2. `src/hooks/useVTracer.ts` wraps conversion in React state. Its monotonic
   sequence ID ensures a newer run supersedes any in-flight run.
3. `src/lib/vtracer.ts` and `src/lib/vtracer.worker.ts` decode the image off the
   main thread (`createImageBitmap` + `OffscreenCanvas`, capping tracing input at
   `2.5 MP`), run preset heuristics, bridge to WebAssembly via `VTracerSession`,
   count `<path` tags in the worker, and coalesce non-segmentation parameter
   tweaks so the cached segmentation survives rapid edits. The root `<svg>`
   keeps the source image's width/height while its `viewBox` stays in traced
   pixels; the wasm serializer writes both, so no markup patching happens in
   JavaScript. `releaseImage()` frees the decoded pixels when the workspace is
   left, while the wasm module stays warm.
4. `src/components/PreviewPane.tsx` renders vector blobs directly for lightweight
   outputs, bakes dense SVGs once to a capped PNG preview, and defers inline
   preview on extreme path/byte counts so the main thread never stalls.
5. `src/hooks/useSvgRasterPreview.ts` owns the shared raster-export pipeline
   for the SVG → PNG and SVG → JPG tools: it debounces width/color changes,
   caps live preview canvases to `1600px`, estimates encoded sizes, and exports.
   `src/components/SvgToPngPage.tsx` and `src/components/SvgToJpgPage.tsx` only
   supply their controls and copy; `src/lib/svgRaster.ts` and
   `src/lib/raster.worker.ts` compress PNG/JPEG blobs off the main thread via
   `OffscreenCanvas` when supported.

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
| `src/i18n/legal.ts` | English about, contact, privacy, and terms copy |
| `src/components/LegalPage.tsx` | Shared layout for the trust pages |
| `src/components/ConsentBanner.tsx` | First-visit analytics consent choice |
| `vite-plugin-static-html.ts` | Metadata, JSON-LD, SEO shell, sitemap, robots, ads.txt, static 404 |

English remains the default at `/`. Simplified Chinese is served only at
`/zh-cn/`; the Chinese landing page links to the English tool and trust pages.
The header language switch goes to `/zh-cn/` for Chinese and to the matching
English route for English. Removed Chinese subpages must stay 404s and must not
be emitted, linked, or listed in the sitemap.

Trust pages live only at `/about/`, `/contact/`, `/privacy/`, and `/terms/`.
Their copy is typed in `src/i18n/legal.ts` and rendered by
`src/components/LegalPage.tsx`; the build plugin emits static HTML for each
route. Keep the privacy policy aligned with the actual data flows (GA4,
Cloudflare, AdSense) and keep the footer links real `<a href>` elements rather
than JavaScript-only dialogs.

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
  svg-to-jpg/index.html
  svg-to-png/index.html
  zh-cn/index.html
  about/index.html
  contact/index.html
  privacy/index.html
  terms/index.html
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
wasm-pack build wasm --target web --release --out-dir ../vendor/vtracer-wasm-pkg
rm -f vendor/vtracer-wasm-pkg/.gitignore
```

`wasm-pack` resolves `--out-dir` relative to the crate directory, so the
`../` prefix is required to land in the repository's `vendor/` directory.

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
