import { Vector4 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { shapeVectors, type GalaxyShape } from '../../world/galaxyShape';

/** A galaxy's shape as uniforms, under the names of traceGalaxy's inputs. set fills them from a shape. */
export function shapeUniforms() {
  const vector = () => uniform(new Vector4()), number = () => uniform(0);
  const inputs = {
    plan: vector(), build: vector(), look: vector(), ring: vector(), glow: vector(), more: vector(), ramps: vector(), tear: vector(),
    bendX: vector(), bendZ: vector(), haze: number(), beaded: number(), leading: number(), cloud: vector(),
    /** The own number of a spiral that keeps its far picture's arms, or 0. */
    spiral: number(),
    ball: vector(), toward: vector(), side: vector(),
    hoopA: vector(), tintA: vector(), placeA: vector(), hoopB: vector(), tintB: vector(), placeB: vector(),
    spokes: vector(), spokeWay: vector(), warmth: vector(),
  };
  const set = (shape: GalaxyShape) => {
    const values = shapeVectors(shape);
    for (const key of Object.keys(inputs) as (keyof typeof inputs)[]) {
      const value = values[key], input = inputs[key];
      if (typeof value === 'number') (input as ReturnType<typeof number>).value = value;
      else (input as ReturnType<typeof vector>).value.fromArray(value);
    }
  };
  return { inputs, set };
}
