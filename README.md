# Murtileyto’s Stringer

Turn a photo into string art, then build it nail by nail.

![The app with the Mona Lisa sample](docs/screenshot.jpg)

You give it a photo. It works out a path for one long thread that goes around nails on
the edge of a round or square board, so that the thread, seen from a little distance,
looks like your photo. Then it guides you through stringing it, one nail at a time.

Everything runs in your browser. Your photos never leave your computer.

## What you can do

**Design**

- Drop in a photo, paste one, or try the built-in sample.
- Crop it and adjust brightness and contrast.
- Pick a round or square board, its size, the number of nails and the thread thickness.
  The pattern updates by itself every time you change something.
- Compare the result with the photo side by side, or turn the board around in 3D.
- **Try variations** solves the same photo in sixteen styles and shows them side by side.
  Different photos suit different styles; click the one you like to use it, or
  **More like this** for eight random variations around it.
- **Face detail** finds faces in the photo and puts extra care into the eyes, nose and
  mouth. You can turn it off.

**Build**

- A big number shows the next nail to go to, and the board highlights the string you're
  on, with numbers around the edge.
- Step with the arrow keys or the buttons, or let it advance on its own.
- It can read each nail number aloud, so your hands stay on the thread.
- Your progress is saved, so you can stop and continue later.

**Export**

- Printable PDF instructions with a tick box for every string.
- A nail template in real size, to print or use for drilling.
- A picture of the result, a project file you can open later, or a link to share the
  pattern (the link doesn't include your photo).

The app is in English and Turkish, with light and dark themes.

## Getting a good result

- **One subject that fills the circle works best.** Crop close: a face that fills most of
  the board comes out far clearer than a face in a wide shot.
- **Clear light and dark areas help.** Flat logos and drawings with big solid areas don't
  work well, because the thread can't make solid black or keep thin white lines clean.
- **Set the thread to what you'll really use.** The defaults are 400 nails, 0.5 mm thread
  and 2,500 strings on a 60 cm board. Thinner thread and more strings show finer detail.
- **You don't have to use every string.** The pattern stops by itself once more strings
  wouldn't help. If it already looks good earlier, just stop building there.
- **The app tells you how many strings and how much thread a pattern needs.** A bigger
  board gives you more room between nails.

## How it works

It picks one string at a time. From the nail the thread is on, it looks at every nail it
could go to next and picks the one whose string makes the picture most like the photo.
Then it does the same from that nail, again and again, until it reaches the number of
strings you set, or until no string would make the picture any closer to the photo.

A few things make the result look like real thread:

- Each string darkens only as much as a thread of that thickness really would on a board
  of that size.
- Where strings cross, the area gets darker, but never darker than solid black.
- A string may cross a light area a little if it helps build up a dark area elsewhere.
- The photo is sharpened a little first, because thread can only show edges the photo has.

The part that picks strings is written in Rust and runs in the background, so the page
stays responsive while it works. A pattern usually takes a few seconds; more nails and
strings take longer.

## Run it yourself

You need [Node.js](https://nodejs.org) (version 20 or newer) and
[Rust](https://rustup.rs). Then add Rust's WebAssembly support once:

```sh
rustup target add wasm32-unknown-unknown
```

In this folder:

```sh
npm install      # once
npm run dev      # start the app, then open the address it prints
```

Other commands:

```sh
npm test         # run the tests
npm run build    # make a ready-to-host website in dist/
```

The `dist/` folder works on any static web host, including GitHub Pages.
Add `?sample` to the address to open the app with the sample photo loaded.

## What's where

| Folder or file | What it is |
|---|---|
| `solver/` | The Rust code that picks the strings |
| `src/main.ts` | Connects everything in the app |
| `src/render/` | Drawing the board in 2D and 3D |
| `src/export/` | PDF, template, picture, project files and share links |
| `src/faces.ts` | Face detail |
| `src/image.ts` | Cropping, brightness, contrast and sharpening |
| `src/i18n.ts` | English and Turkish text |

Project files and share links from the old version of the app still open.

## License

© 2026 Murtileyto. This project is licensed under
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). The full text is
in [LICENSE](LICENSE).

That means you can use, copy and change it for free, as long as you:

- **give credit** to Murtileyto,
- **don't make money with it**: don't sell it, and don't build paid products or services
  on it,
- **keep it open**: anything you make from it must use this same license.

For anything else, ask me first.

The libraries it uses have their own licenses: three.js (MIT), jsPDF (MIT), MediaPipe
(Apache 2.0, used for face detail), the Geist fonts (SIL Open Font License 1.1). The Mona
Lisa sample is in the public domain.
