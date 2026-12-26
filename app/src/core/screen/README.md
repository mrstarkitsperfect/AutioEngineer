# Screen: read it, explain it, point at it

Reads the words in a picture of the screen on the computer itself (Tesseract, Apache 2.0) and works out what is in front.

| File | Job |
|---|---|
| `reader.mjs` | `new Reader(folder).read(png)`: lines and words with their places. The folder is `models/reading` |
| `look.mjs` | `explain({ lines, fl })`, `locate(lines, 'snap')`, `whereabouts(box, size)` |

Taking the picture and drawing the ring are in `main.mjs` (`lookAtScreen`, `pointAt`). `fl` is the answer to the FL script's `look` order: the window and plugin in front, and FL's hint for whatever the mouse is on. Leave it out in other programs.

It reads words. It doesn't recognize icons, waveforms or knob positions, and it doesn't click.
