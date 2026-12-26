/** The journal's pages. Each number's source is noted outside the repo. Ids never change, as journals keep them. */
import type { Page } from './types';

export const pages: readonly Page[] = [
  {
    id: 'sun', title: 'The Sun', chapter: 'Home', of: 'The Sun',
    facts: [
      'About 1.3 million Earths would fit inside it.',
      'Deep in its middle it is about 15 million degrees Celsius.',
    ],
    hint: 'The light you live by comes from the biggest thing near home',
  },
  {
    id: 'mercury', title: 'Mercury', chapter: 'Home', of: 'Mercury',
    facts: [
      'Here, one sunrise to the next takes two of its years.',
      'Deep craters near its poles may hold ice, even this close to the Sun.',
    ],
    hint: 'A small grey world that never strays far from the fire',
  },
  {
    id: 'venus', title: 'Venus', chapter: 'Home', of: 'Venus',
    facts: [
      'It turns backwards, and so slowly that one turn outlasts its year.',
      'Its ground is hot enough to melt lead.',
    ],
    hint: 'The bright neighbour that keeps its face behind a veil',
  },
  {
    id: 'earth', title: 'Earth', chapter: 'Home', of: 'Earth',
    facts: [
      'Ocean covers about seven tenths of it.',
      'It is the only place where we know anything lives.',
    ],
    hint: 'A blue world you already know better than any other',
  },
  {
    id: 'moon', title: 'The Moon', chapter: 'Home', of: 'The Moon',
    facts: [
      'It was likely born when something as big as Mars struck the young Earth.',
      'It is still drifting away, a few centimetres every year.',
    ],
    hint: 'A quiet companion that never turns its back on home',
  },
  {
    id: 'mars', title: 'Mars', chapter: 'Home', of: 'Mars',
    facts: [
      'It has the largest volcano we know among the planets.',
      'Dry river valleys and old lake beds show that water once lay here.',
    ],
    hint: 'Look for a rusty world a little further out than home',
  },
  {
    id: 'jupiter', title: 'Jupiter', chapter: 'Home', of: 'Jupiter',
    facts: [
      'It holds more than twice as much matter as all the other planets together.',
      'It spins round in under ten hours, faster than any other planet.',
      'Its Great Red Spot is a storm bigger than Earth.',
    ],
    hint: 'Seek the giant that wears stripes',
  },
  {
    id: 'io', title: 'Io', chapter: 'Home', of: 'Io',
    facts: [
      'It has hundreds of volcanoes, more than any other world we know.',
      'Some of its plumes rise about 400 kilometres.',
      'It goes round Jupiter in less than two days.',
    ],
    hint: 'A yellow moon of the largest planet that never stops erupting',
  },
  {
    id: 'saturn', title: 'Saturn', chapter: 'Home', of: 'Saturn',
    facts: [
      'It is so light for its size that it would float in water.',
      'Its main rings are mostly only about ten metres thick.',
    ],
    hint: 'One world is circled by wide, bright rings',
  },
  {
    id: 'daphnis', title: 'Daphnis', chapter: 'Home', of: 'Daphnis',
    facts: [
      'This moon is only about 8 kilometres across.',
      'Its pull lifts waves in the ring as high as about 4 kilometres.',
    ],
    hint: 'A small moon that makes waves in a ring',
  },
  {
    id: 'uranus', title: 'Uranus', chapter: 'Home', of: 'Uranus',
    facts: [
      'It is tipped so far that it goes round the Sun on its side.',
      'Near its poles, winter night lasts for decades.',
    ],
    hint: 'Far out, a pale world lies down as it travels',
  },
  {
    id: 'neptune', title: 'Neptune', chapter: 'Home', of: 'Neptune',
    facts: [
      'People worked out where it had to be before they found it in the sky.',
      'One trip round the Sun takes it about 165 of our years.',
    ],
    hint: 'Go to the last and bluest of the great worlds',
  },
  {
    id: 'milky-way', title: 'The Milky Way', chapter: 'Our galaxy', of: 'The Milky Way', outside: true,
    facts: [
      'Our home is one of about 100 billion stars in this great wheel.',
      'The Sun takes about 230 million years to go once around it.',
    ],
    hint: 'To see your whole house, you must first step far outside',
  },
  {
    id: 'proxima-centauri', title: 'Proxima Centauri', chapter: 'Our galaxy', of: { kind: 'star', key: 70666 },
    facts: [
      'No star is closer to the Sun than this one.',
      'A planet circles it once in about 11 days, where water might stay liquid.',
    ],
    hint: 'The nearest neighbour is small, red and easy to overlook',
  },
  {
    id: 'sirius', title: 'Sirius', chapter: 'Our galaxy', of: { kind: 'star', key: 32263 },
    facts: [
      'It is the brightest star in our night sky, and it has a tiny partner.',
      'The partner is smaller than Earth, yet holds nearly as much matter as the Sun.',
    ],
    hint: 'Follow the brightest point in the night',
  },
  {
    id: 'vega', title: 'Vega', chapter: 'Our galaxy', of: { kind: 'star', key: 90979 },
    facts: [
      'It spins so fast that it bulges out around its middle.',
      'We look almost straight down on one of its poles.',
    ],
    hint: 'A blue-white star that whirls so fast it bulges',
  },
  {
    id: 'polaris', title: 'Polaris', chapter: 'Our galaxy', of: { kind: 'star', key: 11734 },
    facts: [
      'The North Star is really three stars.',
      'Its light rises and falls, like stars we use to measure far galaxies.',
    ],
    hint: 'Sailors looked north for this steady friend',
  },
  {
    id: 'alcyone', title: 'Alcyone', chapter: 'Our galaxy', of: { kind: 'star', key: 17661 },
    facts: [
      'It is the brightest of the Pleiades, also called the Seven Sisters.',
      'The sisters are really a family of more than a thousand stars.',
    ],
    hint: 'Find the brightest of a little huddle of sisters',
  },
  {
    id: 'betelgeuse', title: 'Betelgeuse', chapter: 'Our galaxy', of: { kind: 'star', key: 27919 },
    facts: [
      'Put it where the Sun is, and it would swallow Mars.',
      'In 2019 it faded, likely hidden by a cloud of its own dust.',
      'One day it will explode, though probably not soon.',
    ],
    hint: 'A huge red star on the shoulder of a hunter',
  },
  {
    id: 'rigel', title: 'Rigel', chapter: 'Our galaxy', of: { kind: 'star', key: 24378 },
    facts: [
      'It gives out about 100,000 times as much light as the Sun.',
      'This blue giant is expected to end its life in a huge explosion.',
    ],
    hint: 'The hunter has a blazing blue foot',
  },
  {
    id: 'trappist-1', title: 'TRAPPIST-1', chapter: 'Our galaxy', of: 'TRAPPIST-1',
    facts: [
      'This red star is barely larger than the planet Jupiter.',
      'All seven of its planets would fit inside Mercury\'s path around our Sun.',
    ],
    hint: 'A small red ember with a crowd of seven around it',
  },
  {
    id: 'trappist-1-b', title: 'TRAPPIST-1 b', chapter: 'Our galaxy', of: 'TRAPPIST-1 b',
    facts: [
      'A whole year here lasts only about a day and a half.',
      'Its day side is about 230 degrees Celsius, with seemingly little or no air.',
    ],
    hint: 'Closest of seven to its small red fire',
  },
  {
    id: 'trappist-1-c', title: 'TRAPPIST-1 c', chapter: 'Our galaxy', of: 'TRAPPIST-1 c',
    facts: [
      'A whole year here lasts less than two and a half days.',
      'The Webb telescope found it is unlikely to have a thick blanket of carbon dioxide, as Venus does.',
      'Its day side is a little over 100 degrees Celsius.',
    ],
    hint: 'Step one world out from the closest to the small red fire',
  },
  {
    id: 'trappist-1-d', title: 'TRAPPIST-1 d', chapter: 'Our galaxy', of: 'TRAPPIST-1 d',
    facts: [
      'A whole year here lasts only about four days.',
      'The Webb telescope found no sign here of water, methane or carbon dioxide, gases found in our own air.',
      'It may have very thin air, thick high clouds, or no air at all.',
    ],
    hint: 'Third in line, counting out from the small red fire',
  },
  {
    id: 'trappist-1-e', title: 'TRAPPIST-1 e', chapter: 'Our galaxy', of: 'TRAPPIST-1 e',
    facts: [
      'Water could lie on this world, but only if it has air.',
      'Nobody knows yet whether it does.',
    ],
    hint: 'Among seven sisters, seek one neither too warm nor too cold',
  },
  {
    id: 'trappist-1-f', title: 'TRAPPIST-1 f', chapter: 'Our galaxy', of: 'TRAPPIST-1 f',
    facts: [
      'A whole year here lasts about nine days.',
      'With the right kind of air, water could stay liquid here.',
    ],
    hint: 'Fifth of the seven, counting out from the red star',
  },
  {
    id: 'trappist-1-g', title: 'TRAPPIST-1 g', chapter: 'Our galaxy', of: 'TRAPPIST-1 g',
    facts: [
      'A whole year here lasts about twelve days.',
      'It is a little wider than Earth, and about a third heavier.',
    ],
    hint: 'Sixth of the seven, the next to last out into the cold',
  },
  {
    id: 'trappist-1-h', title: 'TRAPPIST-1 h', chapter: 'Our galaxy', of: 'TRAPPIST-1 h',
    facts: [
      'It is the outermost of the seven, and a year here lasts about 19 days.',
      'Warmed by its star alone, it would be about 100 degrees Celsius below freezing.',
    ],
    hint: 'Go to the far edge of the family of seven',
  },
  {
    id: 'omega-centauri', title: 'Omega Centauri', chapter: 'Our galaxy', of: 'Omega Centauri',
    facts: [
      'Nearly 10 million old stars; in the middle they are only about a third of a light-year apart.',
      'A black hole of at least 8,200 Suns may hide at its heart, but that is not confirmed: many small ones could explain it too.',
      'Its place and size are measured. The single stars you see are imagined.',
    ],
    hint: 'A fuzzy spot in the southern sky that is far more than one star',
  },
  {
    id: 'omega-centauri-hole', title: 'Omega Centauri black hole', chapter: 'Our galaxy', of: 'Omega Centauri black hole',
    facts: [
      'This is only a candidate: a black hole of at least 8,200 Suns that may sit in the middle of the cluster.',
      'Many small black holes could move the stars there just as well.',
      'What you see of it here is imagined.',
    ],
    hint: 'Deep in the middle of a great ball of stars, something may be hiding',
  },
  {
    id: 'eta-carinae', title: 'Eta Carinae', chapter: 'Our galaxy', of: 'Eta Carinae',
    facts: [
      'In the 1840s it flared until it was the second brightest star of the night sky.',
      'The two lobes it threw off are still flying apart, at up to about 650 km a second.',
      'At its heart are two very heavy stars that circle each other every five and a half years.',
    ],
    hint: 'Far in the southern sky a giant star wears two clouds of its own making',
  },
  {
    id: 'eta-carinae-a', title: 'Eta Carinae A', chapter: 'Our galaxy', of: 'Eta Carinae A',
    facts: [
      'The larger of a pair of stars, about 100 times as heavy as the Sun.',
      'It is usually taken to be the one that erupted in the 1840s. Why it did is disputed.',
      'Its size is rough and its surface here is imagined.',
    ],
    hint: 'Deep between two clouds burns the greater of two giants',
  },
  {
    id: 'eta-carinae-b', title: 'Eta Carinae B', chapter: 'Our galaxy', of: 'Eta Carinae B',
    facts: [
      'The hotter, smaller partner, which goes round the larger star every five and a half years.',
      'It has never been seen directly: it is known by its effect on the light around it.',
      'Its size is a guess and its look is imagined.',
    ],
    hint: 'A hidden partner circles the giant between two clouds',
  },
  {
    id: 'red-rectangle', title: 'Red Rectangle', chapter: 'Our galaxy', of: 'Red Rectangle',
    facts: [
      'A dying star is shedding its outer layers. It began about 14,000 years ago.',
      'A thick ring of dust round it and its companion squeezes what flows out into two cones.',
      'Seen from the side the cones make an X with rungs like a ladder. Why there are rungs is still argued over.',
    ],
    hint: 'A small rusty ladder in the faint constellation of the Unicorn',
  },
  {
    id: 'hd-44179', title: 'HD 44179', chapter: 'Our galaxy', of: 'HD 44179',
    facts: [
      'This dying star at the middle of the Red Rectangle is throwing off its outer layers.',
      'It has a companion, and the two circle each other in about 320 days.',
      'Its size is rough and its surface here is imagined.',
    ],
    hint: 'At the crossing of a rusty X, an old star is coming apart',
  },
  {
    id: 'hd-44179-companion', title: 'HD 44179 companion', chapter: 'Our galaxy', of: 'HD 44179 companion',
    facts: [
      'Nobody has seen this star. It gives itself away by how the dying star moves.',
      'It takes about 320 days to go round, inside a thick ring of dust.',
      'Its look here is imagined.',
    ],
    hint: 'An unseen partner travels beside the old star inside the dark ring',
  },
  {
    id: 'apep', title: 'Apep', chapter: 'Our galaxy', of: 'Apep',
    facts: [
      'Two very hot, heavy stars here make dust only when they pass close, about once in 190 years.',
      'Four shells of it show the last 700 years. A third star has cut a great hole through them all.',
      'How far off it is remains disputed: about 8,000 light-years, or nearly twice that.',
    ],
    hint: 'In the southern sky, a pinwheel of dust named for a serpent',
  },
  {
    id: 'apep-a', title: 'Apep A', chapter: 'Our galaxy', of: 'Apep A',
    facts: [
      'A Wolf-Rayet star: very hot and heavy, blowing off its outer layers in a fierce wind.',
      'Where its wind meets its partner\'s, dust can form.',
      'Its size is rough and its surface here is imagined.',
    ],
    hint: 'Inside the shells of the serpent, one of two fierce stars',
  },
  {
    id: 'apep-b', title: 'Apep B', chapter: 'Our galaxy', of: 'Apep B',
    facts: [
      'The second Wolf-Rayet star of the pair at the middle of the pinwheel.',
      'The two pass close to each other about once in 190 years.',
      'Its size is rough and its surface here is imagined.',
    ],
    hint: 'The serpent has two fiery heads: find the other one',
  },
  {
    id: 'apep-companion', title: 'Apep companion', chapter: 'Our galaxy', of: 'Apep companion',
    facts: [
      'A supergiant third star, far out from the pair.',
      'Its wind has cut the great hole through the shells of dust.',
      'Its size is rough and its surface here is imagined.',
    ],
    hint: 'Look apart from the serpent\'s two heads for the one that tears its shells',
  },
  {
    id: 'pds-70', title: 'PDS 70', chapter: 'Our galaxy', of: 'PDS 70',
    facts: [
      'A young star whose planets are still being made out of the disc round it.',
      'Two of them have been seen directly, in a wide gap that they are clearing in the dust.',
      'The outer one has a small disc of its own, where moons may be forming.',
    ],
    hint: 'A young star in the Centaur, with a ring round it and something growing inside',
  },
  {
    id: 'pds-70-a', title: 'PDS 70 A', chapter: 'Our galaxy', of: 'PDS 70 A',
    facts: [
      'A young star, only a few million years old.',
      'It is a little less heavy than our Sun.',
      'Its size and heat are measured. Its surface here is imagined.',
    ],
    hint: 'At the middle of a ring in the Centaur burns a very young star',
  },
  {
    id: 'pds-70-b', title: 'PDS 70 b', chapter: 'Our galaxy', of: 'PDS 70 b',
    facts: [
      'A planet still gathering gas, about twice as wide as Jupiter.',
      'One trip round its young star takes it more than a century.',
      'Its place and size are measured. Its face here is imagined.',
    ],
    hint: 'A newborn giant clears a path in the young star\'s dust',
  },
  {
    id: 'pds-70-c', title: 'PDS 70 c', chapter: 'Our galaxy', of: 'PDS 70 c',
    facts: [
      'The outer of the two planets seen forming here, about twice as wide as Jupiter.',
      'It has a small disc of its own, where moons may be forming.',
      'Its place and size are measured. Its face here is imagined.',
    ],
    hint: 'Further out in the same young disc, a giant wears a disc of its own',
  },
  {
    id: 'wasp-12b', title: 'WASP-12b', chapter: 'Our galaxy', of: 'WASP-12b',
    facts: [
      'A planet wider than Jupiter that goes round its star in just 26 hours.',
      'The star pulls it into the shape of an egg and draws gas out of it. It has a few million years left.',
      'The stream and the ring it may feed come from computer models. Nobody has seen them.',
    ],
    hint: 'In the Charioteer, a giant world that its own star is slowly eating',
  },
  {
    id: 'wasp-12', title: 'WASP-12', chapter: 'Our galaxy', of: 'WASP-12',
    facts: [
      'Here a star and a giant planet circle close together, about 1,400 light-years from the Sun.',
      'The planet is losing gas. The orbit and sizes are measured.',
      'The stream of gas and the ring are from computer models and have not been seen.',
    ],
    hint: 'A star and its doomed giant, seen together in the Charioteer',
  },
  {
    id: 'wasp-12-a', title: 'WASP-12 A', chapter: 'Our galaxy', of: 'WASP-12 A',
    facts: [
      'A star much wider than the Sun, about 1.7 times across, and a little hotter.',
      'Its planet, WASP-12b, is so close that it goes round in just 26 hours.',
      'Its size and heat are measured. Its surface here is imagined.',
    ],
    hint: 'In the Charioteer, a yellow-white star that feeds on its own planet',
  },
  {
    id: 'pillars', title: 'Pillars of Creation', chapter: 'Our galaxy', of: 'Pillars of Creation',
    facts: [
      'Towers of cold gas and dust in the Eagle Nebula, the longest about four light-years tall.',
      'Light from hot young stars eats them away, and makes their tops glow. New stars are forming inside.',
      'From Earth they seem side by side, but they stand at different depths.',
    ],
    hint: 'In the tail of the Serpent, three dark towers where stars are born',
  },
  {
    id: 'ztf-j1539', title: 'ZTF J1539+5027', chapter: 'Our galaxy', of: 'ZTF J1539+5027',
    facts: [
      'Two white dwarfs, the cores left behind by stars, circle each other in under seven minutes.',
      'They are only about a fifth as far apart as Earth and the Moon.',
      'Seen from home, they take turns to pass in front of one another.',
    ],
    hint: 'Two tiny embers that whirl round each other in minutes',
  },
  {
    id: 'ztf-j1539-hot', title: 'ZTF J1539+5027, the hot star', chapter: 'Our galaxy', of: 'ZTF J1539+5027, hot star',
    facts: [
      'The hotter of the two white dwarfs, about 48,900 degrees.',
      'It holds about six tenths as much matter as the Sun, in a ball less than twice as wide as Earth.',
      'Its surface here is imagined.',
    ],
    hint: 'The smaller and fiercer of two whirling embers',
  },
  {
    id: 'ztf-j1539-cool', title: 'ZTF J1539+5027, the cool star', chapter: 'Our galaxy', of: 'ZTF J1539+5027, cool star',
    facts: [
      'The lighter white dwarf, about a fifth as heavy as the Sun, and yet the wider of the two.',
      'The side that faces its partner is heated by it.',
      'Its surface here is imagined.',
    ],
    hint: 'The larger and dimmer of two whirling embers',
  },
  {
    id: 'large-magellanic-cloud', title: 'Large Magellanic Cloud', chapter: 'Other galaxies', of: { kind: 'galaxy', key: 'ESO056-115' },
    facts: [
      'This small galaxy travels with ours, like a companion.',
      'In 1987 a star blew up here, the nearest such blast seen in centuries.',
    ],
    hint: 'Look for the larger of two soft clouds beside our galaxy',
  },
  {
    id: 'small-magellanic-cloud', title: 'Small Magellanic Cloud', chapter: 'Other galaxies', of: { kind: 'galaxy', key: 'NGC0292' },
    facts: [
      'In 1912 Henrietta Leavitt studied flickering stars here.',
      'Her discovery gave us a way to measure how far away galaxies are.',
    ],
    hint: 'The little sister of two clouds holds a clue to distance',
  },
  {
    id: 'andromeda', title: 'Andromeda Galaxy', chapter: 'Other galaxies', of: { kind: 'galaxy', key: 'NGC0224' },
    facts: [
      'On a dark night you can see this whole galaxy with just your eyes.',
      'The Hubble telescope has picked out over 100 million separate stars in it.',
    ],
    hint: 'A great tilted wheel, the big neighbour of our own',
  },
  {
    id: 'triangulum', title: 'Triangulum Galaxy', chapter: 'Other galaxies', of: { kind: 'galaxy', key: 'NGC0598' },
    facts: [
      'It is about half as wide as our galaxy.',
      'It makes new stars far more busily than its big neighbour Andromeda.',
    ],
    hint: 'A loose, pale spiral keeps close to our great neighbour\'s side of the sky',
  },
  {
    id: 'centaurus-a', title: 'Centaurus A', chapter: 'Other galaxies', of: { kind: 'galaxy', key: 'NGC5128' },
    facts: [
      'It seems to be what is left of two galaxies that crashed together.',
      'At its heart sits a black hole of about 100 million Suns or more.',
    ],
    hint: 'A round glow with a dark band drawn across its face',
  },
  {
    id: 'whirlpool', title: 'Whirlpool Galaxy', chapter: 'Other galaxies', of: { kind: 'galaxy', key: 'NGC5194' },
    facts: [
      'A small galaxy has been sliding past behind it for hundreds of millions of years.',
      'That visitor\'s pull may have helped draw out its bold arms.',
    ],
    hint: 'Seek a spiral with a small friend at the end of one arm',
  },
  {
    id: 'sombrero', title: 'Sombrero Galaxy', chapter: 'Other galaxies', of: { kind: 'galaxy', key: 'NGC4594' },
    facts: [
      'About 2,000 tight balls of stars swarm around it.',
      'That is about ten times as many as our own galaxy has.',
    ],
    hint: 'Seen almost edge-on, one galaxy shows a bright bulge and a dark rim',
  },
  {
    id: 'perseus-a', title: 'Perseus A', chapter: 'Other galaxies', of: { kind: 'galaxy', key: 'NGC1275' },
    facts: [
      'The giant galaxy at the middle of the Perseus cluster, also called NGC 1275.',
      'Red threads of gas reach far out from it, some 20,000 light-years long and only about 200 wide.',
      'The black hole at its centre blows bubbles in the hot gas round it, and seems to draw threads up behind them.',
    ],
    hint: 'In the constellation of Perseus, a galaxy caught in a red net',
  },
  {
    id: 'm87', title: 'M87', chapter: 'Other galaxies', of: { kind: 'galaxy', key: 'NGC4486' },
    facts: [
      'This giant galaxy holds several trillion stars.',
      'In 2019 its black hole became the first ever shown in a picture.',
      'That black hole weighs about as much as 6.5 billion Suns.',
    ],
    hint: 'A giant smooth ball of light hides a famous shadow',
  },
  {
    id: 'hoags-object', title: 'Hoag\'s Object', chapter: 'Other galaxies', of: 'Hoag\'s Object',
    facts: [
      'A ring of young blue stars, about 121,000 light-years across, circles an old yellow core.',
      'How it formed is disputed: a collision, a bar that broke up, or gas slowly gathering.',
      'Its size and place are measured. Its thickness, side view and single stars are imagined.',
    ],
    hint: 'A perfect blue ring with a golden ball floating in the middle',
  },
  {
    id: 'cartwheel', title: 'Cartwheel Galaxy', chapter: 'Other galaxies', of: 'Cartwheel Galaxy',
    facts: [
      'A smaller galaxy passed through it, and a ring of new stars is still spreading outwards.',
      'Which one did it is disputed, and so is when: from 200 to 440 million years before the light we see left it.',
      'Its size and place are measured. Its shape and tilt are judged by eye from a picture, and its depth and stars imagined.',
    ],
    hint: 'A great wheel with spokes, rolling through the far southern sky',
  },
  {
    id: 'sagittarius-a', title: 'Sagittarius A*', chapter: 'Black holes', of: 'Sagittarius A*',
    facts: [
      'This black hole holds about as much matter as 4 million Suns.',
      'One star races round it in about 16 years.',
      'At its closest, that star moves at almost 3 percent of light\'s speed.',
    ],
    hint: 'At the very middle of home\'s great wheel, something dark waits',
  },
  {
    id: 'gaia-bh1', title: 'Gaia BH1', chapter: 'Black holes', of: 'Gaia BH1',
    facts: [
      'It is one of the nearest black holes we know of.',
      'It weighs nearly as much as 10 Suns, and gives off no light.',
      'It was found because the star going round it wobbled across the sky.',
    ],
    hint: 'Where a lone yellow star circles nothing at all, look at the nothing',
  },
  {
    id: 'gaia-bh1-star', title: 'Gaia BH1\'s star', chapter: 'Black holes', of: 'Gaia BH1\'s star',
    facts: [
      'This star is much like our Sun.',
      'It takes about 186 days to go once round its dark partner.',
    ],
    hint: 'A yellow dancer gives away a partner that cannot be seen',
  },
  {
    id: 'cygnus-x-1', title: 'Cygnus X-1', chapter: 'Black holes', of: 'Cygnus X-1',
    facts: [
      'This black hole weighs about as much as 21 Suns, by a measurement made in 2021.',
      'It pulls gas from a blue star into a swirling disk, and some is shot out in jets.',
      'Stephen Hawking once bet that it was not a black hole, and lost.',
    ],
    hint: 'Beside a great blue star, look for a small glowing whirl',
  },
  {
    id: 'ss-433', title: 'SS 433', chapter: 'Black holes', of: 'SS 433',
    facts: [
      'It shoots two jets of gas, opposite ways, at about a quarter of the speed of light.',
      'The jets swing round every 162 days, so the gas they leave behind draws two corkscrews.',
      'What sits in the middle is probably a black hole, but its mass is disputed. No picture shows its disk.',
    ],
    hint: 'In our own galaxy, look for two spirals of light winding out from one point',
  },
  {
    id: 'ss-433-star', title: 'SS 433\'s star', chapter: 'Black holes', of: 'SS 433\'s star',
    facts: [
      'A white supergiant that goes round its dark partner about every 13 days.',
      'Gas from it feeds the disc from which the two jets spring.',
      'Its size and surface here are imagined.',
    ],
    hint: 'At the middle of the corkscrews, a white giant feeds them',
  },
  {
    id: 'hde-226868', title: 'HDE 226868', chapter: 'Black holes', of: 'HDE 226868',
    facts: [
      'This blue supergiant and a black hole circle each other every 5.6 days.',
      'The gas it gives the black hole flows mostly along the line between them.',
    ],
    hint: 'A huge blue lantern is feeding a dark neighbour',
  },
  {
    id: 'rx-j1856', title: 'RX J1856.5-3754', chapter: 'Neutron stars', of: 'RX J1856.5-3754',
    facts: [
      'Its surface is fiercely hot, about 700,000 degrees Celsius.',
      'It moves fast enough that telescopes saw it shift across the sky within a few years.',
    ],
    hint: 'The nearest of the tiny dead stars to home drifts bare and alone',
  },
  {
    id: 'psr-j0437', title: 'PSR J0437-4715', chapter: 'Neutron stars', of: 'PSR J0437-4715',
    facts: [
      'It spins about 174 times every second.',
      'Of the pulsars that turn in a few thousandths of a second, it is the nearest yet seen.',
    ],
    hint: 'One tiny dead star has had its mass and size measured: its label says so',
  },
  {
    id: 'hercules-x1', title: 'Hercules X-1', chapter: 'Neutron stars', of: 'Hercules X-1',
    facts: [
      'It pulls gas from a star a little over twice the weight of the Sun, which circles it every 1.7 days.',
      'The side of that star which faces it is heated by its X-rays, thousands of degrees hotter than the other.',
      'Its disk is warped and swings round every 35 days, at times hiding it from view.',
    ],
    hint: 'A tiny dead star is being fed: look for a disk round it and a drawn-out star beside it',
  },
  {
    id: 'hz-herculis', title: 'HZ Herculis', chapter: 'Neutron stars', of: 'HZ Herculis',
    facts: [
      'This star goes round the neutron star Hercules X-1 every 1.7 days.',
      'It is drawn out towards its partner and loses gas to it.',
      'The side that faces the neutron star is heated by its X-rays. Its surface here is imagined.',
    ],
    hint: 'A drawn-out star with one hot face feeds a tiny neighbour',
  },
  {
    id: 'vela-pulsar', title: 'Vela pulsar', chapter: 'Neutron stars', of: 'Vela pulsar',
    facts: [
      'It spins more than 11 times every second.',
      'The star it came from blew up over 10,000 years ago.',
      'It shoots out a jet of particles at about 70 percent of the speed of light.',
    ],
    hint: 'A small young heart sits wrapped in curved arcs of light',
  },
  {
    id: 'crab-pulsar', title: 'Crab pulsar', chapter: 'Neutron stars', of: 'Crab pulsar',
    facts: [
      'It is what was left by an exploding star that Chinese astronomers saw in 1054.',
      'It spins about 30 times every second.',
      'Its energy lights up the great cloud around it.',
    ],
    hint: 'Something small ticks at the heart of a ragged, glowing cloud',
  },
  {
    id: 'xte-j1810', title: 'XTE J1810-197', chapter: 'Neutron stars', of: 'XTE J1810-197',
    facts: [
      'It is a magnetar: a dead star with an enormously strong magnetic field.',
      'It turns once in about five and a half seconds.',
      'In 2006 it showed that magnetars can send out radio pulses.',
    ],
    hint: 'One tiny star is wrapped in fiercer magnetism than all the rest',
  },
  {
    id: 'bootes-void', title: 'The Boötes Void', chapter: 'The edge', of: 'The Boötes Void',
    facts: [
      'This is a hollow in space about 290 million light-years across.',
      'It is not quite empty: some unusual galaxies live inside.',
    ],
    hint: 'Travel to where the galaxies suddenly stop crowding',
  },
  {
    id: 'rbh-1', title: 'RBH-1', chapter: 'The edge', of: 'RBH-1',
    facts: [
      'This may be a giant black hole thrown out of its own galaxy.',
      'If so, it flies at about 950 kilometres every second.',
      'Not every astronomer agrees that it is there.',
    ],
    hint: 'Something unseen is fleeing, and bends the light behind it',
  },
  {
    id: 'runaway-trail', title: 'The runaway trail', chapter: 'The edge', of: 'The runaway trail',
    facts: [
      'This line of young stars is about 200,000 light-years long.',
      'Hubble came upon it purely by chance.',
      'Some astronomers think it is really a thin galaxy seen from its edge.',
    ],
    hint: 'A thin bright thread runs across the dark: follow it',
  },
  {
    id: 'runaway-galaxy', title: 'The galaxy it left', chapter: 'The edge', of: 'The galaxy it left',
    facts: [
      'A black hole may have been flung out of here, leaving stars in its wake.',
      'The idea is that two galaxies joined, and their black holes then tussled.',
    ],
    hint: 'Walk back along the thread to where it may have begun',
  },
  {
    id: '3c-273', title: '3C 273', chapter: 'The edge', of: '3C 273',
    facts: [
      'It was the first quasar ever found, in 1963.',
      'Seen from 30 light-years, it would shine as brightly as our Sun.',
      'It fires a jet about 200,000 light-years long.',
    ],
    hint: 'It looks like a star, but it shines from unimaginably far away',
  },
  {
    id: 'oj-287', title: 'OJ 287', chapter: 'The edge', of: 'OJ 287',
    facts: [
      'Its light set out about 3.5 billion years ago, and its jet points almost straight at us.',
      'One explanation of what we see, which others dispute: two black holes, of 18 billion and 150 million Suns.',
      'In that picture the small one punches through the large one’s disk twice every 12 years.',
    ],
    hint: 'A far beacon that flares about every dozen years',
  },
  {
    id: 'glimpse-17775', title: 'GLIMPSE-17775', chapter: 'The edge', of: 'GLIMPSE-17775',
    facts: [
      'One of the small red dots that the Webb telescope found in the early universe.',
      'One idea is that it is a "black hole star": a black hole wrapped in a thick cocoon of gas. This is not proven.',
      'No one has seen it as more than a dot. The close view here is imagined.',
    ],
    hint: 'A tiny red dot, very far off, that may hide a hole in a cocoon',
  },
  {
    id: 'glimpse-17775-hole', title: 'The hole in GLIMPSE-17775', chapter: 'The edge', of: 'The hole in GLIMPSE-17775',
    facts: [
      'A black hole of about 5 million Suns may sit inside this red dot. Its mass is an estimate.',
      'The idea of a hole inside a cocoon of gas is not proven.',
      'The disc and all you see here are imagined.',
    ],
    hint: 'Inside the far red cocoon, seek what may be feeding',
  },
  {
    id: '3c-273-galaxy', title: 'The galaxy of 3C 273', chapter: 'The edge', of: 'The galaxy of 3C 273',
    facts: [
      'This giant, rounded galaxy is home to a quasar.',
      'Its heart shines so fiercely that Hubble had to block the glare to study it.',
    ],
    hint: 'Look past the dazzling lamp to the house around it',
  },
];
