# Space Voyage

A relaxing space exploration game that runs in your browser. No combat, no timers, no way to fail.

So far there is one place to visit: Sagittarius A*, the black hole at the centre of the Milky Way. Start a light-year away, where it is only a speck, and fly in until you skim its glowing disc.

- The black hole is at its true size, and its gravity bends the light of the disc and stars around it.
- The disc's colour and brightness are artistic, since the real one is dim. Its gas also moves much faster than in reality.
- The stars around it are imagined.

**Play it:** https://rohitv-dev.github.io/space-voyage/ (needs a current Chrome or Edge on a computer)

## Controls

| Key | Action |
| --- | --- |
| Drag | Look around |
| W A S D | Fly |
| Space / C | Up / down |
| Q / E | Roll |
| Shift | Fly faster |
| F | Fly to the black hole |
| G | Change quality |
| P | Show performance |

## Run it

You need Node.js 22.12 or newer, and a browser with WebGPU, such as a current Chrome or Edge on a computer.

```sh
npm install
npm run dev
```

Then open http://localhost:5173.

`npm run build` makes the finished site in `dist`. [docs/development.md](docs/development.md) explains the code and how to test it.

It is tuned for 60 fps at 1080p on a GTX 1660 Super. Quality drops automatically on slower graphics cards, but those have not been tested.

## Credits

Built with [Three.js](https://threejs.org). The look was guided by images from NASA's Goddard Space Flight Center, the NASA Scientific Visualization Studio, and the NASA/ESA Hubble Space Telescope. They are not part of the game. Full credits are in [references/notes.md](references/notes.md).

Just for fun, built with Claude.
