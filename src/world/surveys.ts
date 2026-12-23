import { displacement, type Position } from '../space/frames';
import { length } from '../space/vec3';

/** A region that people have really looked at. Nothing imagined may be put inside it. */
export interface Survey {
  readonly name: string;
  readonly centre: Position;
  readonly radius: number; // metres
  /** What it is known to lack, or what is drawn there by other means. */
  readonly of: 'stars' | 'galaxies';
  readonly source: string;
}

/** The same region in the units of a cell grid, ready to be sent to a worker. */
export interface Gap { readonly x: number; readonly y: number; readonly z: number; readonly radius: number }

/** Regions of one kind, measured from an origin in the given unit. */
export function gapsFor(surveys: readonly Survey[], of: Survey['of'], origin: Position): Gap[] {
  const { unit } = origin.frame;
  return surveys.filter((survey) => survey.of === of).map(({ centre, radius }) => {
    const [x, y, z] = displacement(origin, centre);
    return { x: x / unit, y: y / unit, z: z / unit, radius: radius / unit };
  });
}

export function inGap(gaps: readonly Gap[], x: number, y: number, z: number): boolean {
  return gaps.some((g) => (x - g.x) ** 2 + (y - g.y) ** 2 + (z - g.z) ** 2 < g.radius ** 2);
}

/** The survey that a position lies in, if any. */
export const surveyAt = (surveys: readonly Survey[], at: Position): Survey | undefined =>
  surveys.find(({ centre, radius }) => length(displacement(centre, at)) < radius);
