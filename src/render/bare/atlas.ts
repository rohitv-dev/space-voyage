import type { Vec3 } from '../../space/vec3';

/**
 * The sky all round one point, as six square views in one picture of 3 x 2 cells. The shader is built from these numbers.
 */
export const COLUMNS = 3, ROWS = 2;
/** Pixels to a side of one view, of which BORDER at each edge repeat the views beside it, so that seams blend. */
export const FACE = 1280, BORDER = 8;
/** The tangent of half of a view's angle: a little more than 90 degrees. */
export const FACE_SCALE = FACE / (FACE - 2 * BORDER);
/** Pixels to a side of a view of the nucleus round the hole, which is smooth. The views lie as those of the sky. */
export const NEAR_FACE = 160;

export interface Face { readonly forward: Vec3; readonly right: Vec3; readonly up: Vec3 }

/** In the order +x, -x, +y, -y, +z, -z, which the lookup counts on. */
export const FACES: readonly Face[] = [
  { forward: [1, 0, 0], right: [0, 0, 1], up: [0, 1, 0] },
  { forward: [-1, 0, 0], right: [0, 0, -1], up: [0, 1, 0] },
  { forward: [0, 1, 0], right: [1, 0, 0], up: [0, 0, 1] },
  { forward: [0, -1, 0], right: [1, 0, 0], up: [0, 0, -1] },
  { forward: [0, 0, 1], right: [-1, 0, 0], up: [0, 1, 0] },
  { forward: [0, 0, -1], right: [1, 0, 0], up: [0, 1, 0] },
];

/** Where the view of a face lies in the picture, in pixels from the top left. */
export const faceCorner = (face: number): [x: number, y: number] => [(face % COLUMNS) * FACE, Math.floor(face / COLUMNS) * FACE];
