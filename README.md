# Space Voyage

A relaxing space exploration game that runs in your browser. No combat, no timers, no way to fail.

You start above Earth. The planets turn and go round the Sun 1,000 times faster than in reality, and time slows to its real speed as you come down to the ground or to Saturn's rings. Circle the planets, drift among the stars, or leave the galaxy, in any direction and for as long as you like. There are no loading screens.

A refresh brings you back to where you were. A new tab starts above Earth.

Two places to try:

- **Sagittarius A\*,** the black hole at the centre of the Milky Way. Fly in until you skim its glowing disc.
- **The Boötes Void,** a real region with almost no galaxies. The flight there takes about 90 seconds, from Earth past streaking stars and thousands of galaxies.

What is real, and what is not:

- Distances and sizes are true. The planets and the Moon start where they were on 23 December 2026, and turn and move along their real oval, tilted orbits.
- The planets, Earth included, have the right size and general look, but their land, clouds and craters are made up. Jupiter’s Great Red Spot is the exception: it has the real one’s size and latitude, though not its longitude.
- About 110,000 stars are real ones from a catalogue, with their places, brightness and colours. You can fly to them, and find them by name or by HD or HIP number. Their surfaces are imagined, and so are their sizes, which are estimates. Some distances are uncertain, and the label says which.
- About 10,000 galaxies are real ones too, with their places, brightness, sizes and tilts. Andromeda, the Magellanic Clouds and many more can be found by name or by Messier, NGC or IC number. Their arms and other details are imagined, and some distances are uncertain or estimated from redshifts.
- The Sombrero, Centaurus A, Andromeda, the Whirlpool with its companion, and Triangulum look as in their photos. Spiral galaxies keep their arms from afar to close by.
- The other stars and galaxies, mostly fainter or further ones, are imagined, and the game says so. None of them fill the known void.
- The black hole is at its true size, and its gravity bends the light of the disc and stars around it.
- The disc's colour and brightness are artistic, since the real one is dim. Its gas also moves much faster than in reality.

**Play it:** https://rohitv-dev.github.io/space-voyage/ (needs a current Chrome or Edge on a computer)

| | |
| --- | --- |
| ![The black hole Sagittarius A* and its glowing disc](docs/images/sagittarius-a.jpg) | ![The Whirlpool Galaxy seen close up](docs/images/whirlpool.jpg) |
| Sagittarius A* | The Whirlpool Galaxy |
| ![The Milky Way seen from outside](docs/images/milky-way.jpg) | ![The white star Sirius](docs/images/sirius.jpg) |
| The Milky Way from outside | Sirius |
| ![Saturn and its rings](docs/images/saturn.jpg) | ![The Earth against the stars](docs/images/earth.jpg) |
| Saturn | Earth |

## Controls

With the mouse alone:

| Mouse | Action |
| --- | --- |
| Click a star or planet | Select it: its name, distance and a Fly there button |
| Double click | Fly there at once |
| Drag | Look around, also during an automatic flight |
| Hold the right button | Fly forward, and move the mouse to steer |
| Wheel | Fly faster or slower |

The buttons at the bottom do the rest: Fly there or Stop, Warp, Forward (hold it), Slower and Faster, Light speed, Destinations, Photo, Mute and Help, and Field beside a neutron star. The buttons in the corners open the Journal, the Planets of a star that has them, and your bookmarks; Bookmark keeps the place you are at.

A quiet line tells how long light from where you are takes to reach home, and a faint marker points back to the Sun. Light speed flies straight ahead at exactly the speed of light, in real time, until you press any key or click the view. The minus and plus buttons beside it, or the - and + keys, multiply it by ten at a time, up to 1,000 trillion times light speed, where distant galaxies are a minute or so away.

Sound is on from your first click, tap or key, as browsers require; the Mute button or V turns it off, and that is remembered. Space is silent: the sounds and music are our own, made in the browser.

The game draws about 60 frames a second, to save battery and heat on fast screens. Help, then Settings, turns that off, and holds quality and sound too. To stay smooth it draws every refresh, every second one and so on, and never fewer than 60: 60 a second at 120 and 240 Hz, 72 at 144 Hz, 82.5 at 165 Hz, and all of 75, 90 and 100 Hz.

A first visit asks where you would like to go: Saturn, a black hole, or nowhere yet. Moving the ship answers that too. Short hints above the buttons then tell what you have not tried. The Help button, which stays when the others fade, shows how to play, with all keys and the settings.

With the keyboard:

| Key | Action |
| --- | --- |
| M | Find a destination. Enter flies there, Shift+Enter or its Jump button goes at once, its Warp button goes by warp |
| W A S D | Fly, or take over from an automatic flight |
| Space / C | Up / down, or take over |
| Arrow keys | Look around |
| Q / E | Roll |
| Shift | Fly faster |
| F | Fly to what you look at, or stop |
| R | Warp to what you clicked or look at |
| B | Fly to the black hole of the galaxy you are in or have just reached |
| X | Fly at light speed where you look. Any other key or a click on the view stops |
| - / + | At light speed: ten times slower or faster, up to 1,000 trillion times it |
| L | Show or hide the magnetic field, beside a neutron star |
| Esc | Stop an automatic flight, close the help, or clear the selection |
| J | Journal: the places you have been to, and hints to find more |
| T | Photo mode: hold the moment, look around, zoom, and save a picture |
| N | Planets: a map and list, near a star that has them. Click one to fly there |
| K | Bookmarks: the places you kept with the Bookmark button, to fly back to one |
| V | Sound on or off |
| H | Show or hide the help |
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

Built with [Three.js](https://threejs.org). The look was guided by images from NASA's Goddard Space Flight Center, the NASA Scientific Visualization Studio, the NASA/ESA Hubble Space Telescope, NASA's EPIC camera, the Digitized Sky Survey 2, photos from Apollo 8, Artemis II and the Lunar Reconnaissance Orbiter, ESO, the NASA/ESA/CSA Webb telescope and the TNG simulations. They are not part of the game. Full credits are in [references/notes.md](references/notes.md).

The real stars come from the [HYG database](https://codeberg.org/astronexus/hyg) by David Nash (astronexus), licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The real galaxies come from [OpenNGC](https://github.com/mattiaverga/OpenNGC) by Mattia Verga, under the same licence. The converted data files keep that licence; [public/catalogue/LICENSE.md](public/catalogue/LICENSE.md) lists the sources and what was changed.

Just for fun, built with Claude.
