# Npora Request website

官网：https://request.npora.live

旧 `www.npora.live/#playground` 和 `www.npora.live/api` 由 Npora 总官网提供兼容入口。

主页由 `index.html` 和 `home.js` 提供。独立调试台使用 `playground/index.html`、`scenarios.js` 和 `app.js`，
演示 API 在 `demo-api.js`，由 [Worker 入口](../domain-worker.mjs) 分发。

从 `online-npora` 根目录执行：

```sh
bash scripts/build-site.sh request
export REQUEST_SOURCE_DIR="$PWD/.build/request.EXAMPLE"
npm --prefix "$REQUEST_SOURCE_DIR/.online/request/website" run dev
```

打开 `http://127.0.0.1:8787`。开发脚本同时启动站点 Worker 与状态 Worker，
无需 Cloudflare 登录。本地状态保存在候选检出的 `.online/request/website/.artifacts/`。

部署与验收见[展示站说明](../README.md)，接口和绑定见[实现说明](cloudflare.md)。
官网开发不改变 npm 包版本，也不需要发布 npm。

## SVG icons

[render-pages.mjs](render-pages.mjs) renders named inline SVGs at build time. Pick a symbol that describes the destination or action, such as `<!--icon:wave-->` for streams, `<!--icon:shield-->` for validation and `<!--icon:record-->` for recording. Add new paths on a 24 × 24 grid. The renderer applies the shared 17px size, 1.8 stroke, rounded ends and current text color. Keep translated text in a separate span so changing the language preserves the icon. [build.mjs](build.mjs) applies the same renderer to the shared 404 page.

[app.js](app.js) draws scenario status icons at runtime. Check the text labels and icons in both languages, run and stop a scenario, then test again with reduced motion enabled.

## Languages

The English routes are `/`, `/docs/`, `/api/`, `/features/`, `/migration/axios/`, `/migration/v2/`, `/streaming/`, `/tools/` and `/playground/`.
Their Simplified Chinese counterparts use the same paths under /zh-cn/.
The build generates static HTML, canonical links, language alternatives
and sitemap.xml from the same routes. The URL determines the language.
Both the homepage and console selectors update the current URL in place. Old `/#playground` and `/zh-cn/#playground` links open the corresponding console, preserving the query. Use `/playground/?scenario=retry` to preselect a scenario without running it.
Docs switch between static pages and preserve the current section. Each guide supports local keyword filtering and code copying.
Update guide translations in `docs-zh.js` and the inline `data-zh` attributes in guide HTML. Keep both locales in sync with [the route tests](test/guides.test.mjs).

`translations.js` contains the English and Chinese copy; `i18n.js` applies it to
the page, accessibility labels, title, description, scenario descriptions and
code comments. Switching preserves running requests, results and progress.
Raw API data, error codes, HTTP methods and stream state identifiers are not
translated. Add both language values for new copy, and mark static text with
`data-i18n` (or the corresponding attribute marker).

Run `npm run test:browser` from this directory with `REQUEST_SOURCE_DIR` set to the pinned checkout to cover both languages,
persistence, blocked storage and switching while an SSE stream is running on
desktop and mobile browsers. This website-only change does not require an npm
package release.

## Homepage and recording preview

The `#quickstart` section provides a complete JavaScript example for Node.js 22+,
including installation, the `.mjs` filename, the run command and a copy button.
It uses the public demo API; browser integration notes explain the same-origin
or CORS requirement. Keep this example aligned with the README quick start.

The homepage uses a responsive light layout, a dark code console and a shared
cobalt accent. The build injects a shared header and footer from `render-pages.mjs` for all eighteen localized pages. The ten scenarios run on the dedicated playground page. The recording
section runs one real `/api/user` request through the current source version of
`MockAdapter` and displays `exportMocks()` output for copying. It does not evaluate
the generated script, persist files, or load third-party resources. Its controller
is aborted on page exit, and language changes preserve the generated fixture.

`recording.js` owns this preview. `style.css` includes mobile layouts and a
reduced-motion override. The browser suite exercises the ten scenarios, both
languages, fixture generation and responsive layout.

The branded 404 uses the same English default, URL-based language and stylesheet.
Its separate `not-found.js` bundle keeps missing pages independent of console setup.

## Console updates and page lifecycle

The elapsed clock updates every 100 ms without re-rendering the scenario code,
live output or network table. Results render on network, stream and progress
events; unchanged output text is preserved to avoid repeating live-region
announcements. Changing languages or scenarios still renders the current result.

Leaving the page cancels both the active request and the remaining batch queue.
The browser suite covers this cancellation and verifies that waiting for a
response advances the clock without changing the rest of the console DOM.

## Comparison snapshot

Use the version in the pinned build’s `dist/build.json` for deployment checks. The latest 2.x release receives security fixes. Direct 1.x users to the [migration guide](https://request.npora.live/migration/v2/). The historical benchmark stays on 2.1.0 until a new measurement replaces the dataset and its labels together.

The homepage renders [three run medians](benchmark-2.1.0.json) at build time. The JSON download shares the same file across languages. Preserve the measured commit, package and build hashes when updating the pinned playground. The benchmark and playground can refer to different builds. Reproduce with the [matrix fixture](https://github.com/npora/request/tree/main/benchmark/matrix). Keep archived results linked from the feature guide.
