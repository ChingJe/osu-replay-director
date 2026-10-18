# Third-party notices

osu-replay-director is distributed under the [MIT License](LICENSE). It
includes or depends on the third-party software listed below, each under its
own license. The full license texts ship with each package (in its
`node_modules` folder during development, and alongside the application in
release builds).

This file is kept up to date as dependencies are added; release builds will
include the complete license texts.

## Code ported from other projects

### osu! (osu!lazer)

- Source: <https://github.com/ppy/osu>
- License: MIT
- Copyright (c) ppy Pty Ltd <contact@ppy.sh>

Algorithms ported from osu!lazer will be listed here, and each ported file
names its source in its header. Nothing has been ported yet.

## Runtime dependencies

| Package | Version | License | Copyright |
| --- | --- | --- | --- |
| [Electron](https://github.com/electron/electron) | 44.5.1 | MIT | Copyright (c) Electron contributors; Copyright (c) 2013-2020 GitHub Inc. |
| [Chromium](https://www.chromium.org/) (bundled with Electron) | — | BSD-3-Clause and others | The Chromium Authors; see `LICENSES.chromium.html` in the Electron distribution |
| [Node.js](https://nodejs.org/) (bundled with Electron) | — | MIT and others | Node.js contributors |
| [pixi.js](https://github.com/pixijs/pixijs) | 8.22.0 | MIT | Copyright (c) 2013-2023 Mathew Groves, Chad Engler |
| [@pixi/colord](https://github.com/pixijs/colord) | 2.9.6 | MIT | Copyright (c) Vlad Shilov (the package ships no license file; MIT per its package.json) |
| [@xmldom/xmldom](https://github.com/xmldom/xmldom) | 0.8.15 | MIT | Copyright 2019 - present Christopher J. Brody and other contributors; Copyright 2012 - 2017 @jindw and other contributors |
| [earcut](https://github.com/mapbox/earcut) | 3.2.4 | ISC | Copyright (c) 2026, Mapbox |
| [eventemitter3](https://github.com/primus/eventemitter3) | 5.0.4 | MIT | Copyright (c) 2014 Arnout Kazemier |
| [gifuct-js](https://github.com/matt-way/gifuct-js) | 2.1.2 | MIT | Copyright (c) 2015 Matt Way |
| [js-binary-schema-parser](https://github.com/matt-way/jsBinarySchemaParser) | 2.0.3 | MIT | Copyright (c) 2015 Matt Way |
| [ismobilejs](https://github.com/kaimallea/isMobile) | 1.1.1 | MIT | Copyright (c) 2019 Kai Mallea |
| [parse-svg-path](https://github.com/jkroso/parse-svg-path) | 0.2.0 | MIT | Copyright (c) 2013 Jake Rosoman |
| [yauzl](https://github.com/thejoshwolfe/yauzl) | 3.4.0 | MIT | Copyright (c) 2014 Josh Wolfe |
| [pend](https://github.com/andrewrk/node-pend) | 1.2.0 | MIT | Copyright (c) 2014 Andrew Kelley |
| [tiny-lru](https://github.com/avoidwork/tiny-lru) | 11.4.7 | BSD-3-Clause | Copyright (c) 2026, Jason Mulligan |

Development-only tools (TypeScript, Vite, Vitest, esbuild, Playwright) are not
distributed with the application and are not listed.
