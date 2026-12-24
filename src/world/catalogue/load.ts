import { PlayerError } from '../../PlayerError';
import { TRIES } from '../worker';
import { readGalaxies, readStars, type GalaxyCatalogue, type StarCatalogue } from './read';

async function fetched<T>(file: string, take: (response: Response) => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}catalogue/${file}`);
      if (!response.ok) throw new Error(`${response.status}`);
      return await take(response);
    } catch (error) {
      if (tries >= TRIES) throw new PlayerError('The star catalogue could not be loaded. Check your connection and reload.', { cause: error });
    }
  }
}

const bytes = (response: Response) => response.arrayBuffer();
const list = (response: Response): Promise<unknown> => response.json();

/** The real stars and galaxies. Rejects if a file cannot be fetched or is damaged. */
export async function loadCatalogue(): Promise<{ stars: StarCatalogue; galaxies: GalaxyCatalogue }> {
  const [stars, starNames, galaxies, galaxyNames] = await Promise.all([
    fetched('stars.bin', bytes), fetched('star-names.json', list), fetched('galaxies.bin', bytes), fetched('galaxy-names.json', list),
  ]);
  return { stars: readStars(stars, starNames), galaxies: readGalaxies(galaxies, galaxyNames) };
}
