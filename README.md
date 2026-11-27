# Murtileyto’s Stringer

Turn a photo into a string-art pattern, then build it nail by nail.

- **Design**: drop in a photo, crop it, pick a round or square board, and the pattern
  re-solves live as you change nails, board size or thread thickness. Compare it to the
  photo with the split view, or orbit it in 3D.
- **Build**: a big "next nail" readout, the current string highlighted on a numbered
  board, auto-advance, and optional voice that reads each nail aloud. Progress is saved,
  so you can stop and come back.
- **Export**: printable PDF instructions with tick boxes, a true-scale SVG nail template,
  a PNG of the result, a project file, or a share link (pattern only, no photo).

English and Turkish, light and dark.

## How it works

The solver is a small Rust crate (`solver/`) compiled to WebAssembly and run in a Web
Worker, so the page never freezes. It is greedy: from the current nail, it tries every
nail it may reach and picks the string that most reduces the squared difference between
the photo and the thread drawn so far. It stops early when no remaining string would
improve the picture.

- Strings are rasterised with anti-aliasing, and each covers a share of a pixel equal
  to the thread's real width over the pixel's, so thickness and board size behave
  physically.
- Thread is opaque: overlapping strings approach black instead of adding up past it.
- Being too dark counts less than being too light (0.3×), so strings can cross light
  areas a little on their way to building up dark ones.
- The photo is sharpened before solving (unsharp mask, 2 mm), since strings can only
  draw the edges the target has.
- Every candidate is ranked by a fast estimate (one read per pixel) and the best eight
  are scored exactly.

Defaults are 400 nails, 0.12 mm thread and up to 8,000 strings on a 60 cm board. That
was the clearest setup across a test set of portraits, objects, landscapes and artwork;
fewer nails or thicker thread lose detail quickly. Pictures work best with one subject
filling most of the circle; flat graphics and small faces in wide shots don't.

The UI is plain TypeScript (no framework) built with Vite. three.js and jsPDF are
loaded only when you open the 3D view or export a PDF.

## Develop

Needs Node 20+ and Rust with the WebAssembly target:

```sh
rustup target add wasm32-unknown-unknown
npm install
npm run dev        # builds the solver, then starts Vite
npm test           # TypeScript tests (vitest) + Rust tests
npm run build      # type-check and build a static site into dist/
```

`dist/` is a static site that can be hosted anywhere; it uses relative paths, so a
sub-folder (e.g. GitHub Pages) works.

`/?sample` opens the app with the public-domain sample image loaded.

## Layout

```
solver/            Rust solver (cdylib, no dependencies, tiny C ABI)
src/solver/        worker that hosts the wasm + client that runs one solve at a time
src/render/        2D board (canvas) and lazy 3D board (three.js)
src/ui/            slider fields and the crop & adjust dialog
src/export/        PDF / SVG / PNG export, project files and share links
src/geometry.ts    nail layout and measurements
src/image.ts       crop, brightness/contrast, solver target
src/store.ts       app state + autosave
src/main.ts        wiring
```

Project files and `#project=` share links from the old version still open.

## License

© 2026 Murtileyto. Licensed under
[Creative Commons Attribution-NonCommercial-ShareAlike 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
(CC BY-NC-SA 4.0); the full text is in [LICENSE](LICENSE).

In short, you may use, copy and change this project for free, as long as you:

- **give credit** to Murtileyto and link to the license,
- **don't use it commercially**: no selling it, no paid products or services built on it,
- **share alike**: anything you make from it must be released under this same license,
  so it can't be turned into a closed-source product.

For any other use, ask the author for permission.

Third-party parts keep their own licenses: three.js (MIT), jsPDF (MIT),
MediaPipe Tasks Vision (Apache 2.0; the face model is downloaded from Google at runtime),
Geist fonts (SIL Open Font License 1.1), and the Mona Lisa sample image (public domain).
