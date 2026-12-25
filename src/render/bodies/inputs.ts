/** What the bodies' shaders share that is not itself shader code: their inputs, and how they write numbers. */

/**
 * Every kind of body is drawn by one function with the same inputs. All directions follow the body's own axes, with y
 * towards its north pole, and lengths are in its radii.
 * seed: three numbers in 0..1. ball: distance, apparent radius in radians, share drawn as a disc, and one number that
 * depends on the kind. rings: inner and outer edge, or 0. groundDetail: what rocky ground may cost, both 0..1: x for the slopes
 * of its bumps, y for how early second craters show. The result covers what lies behind it by its alpha.
 */
export const PARAMETERS = `noise: texture_3d<f32>, s: sampler, ray: vec3f, forward: vec3f, toward: vec3f, sun: vec3f, colour: vec3f,
  seed: vec3f, ball: vec4f, pixelAngle: f32, rings: vec2f, groundDetail: vec2f`;
export const INPUTS = `(
  ${PARAMETERS},
) -> vec4f`;

/** A number as these shaders write it, to four places. */
export const wgslNumber = (value: number) => value.toFixed(4);
