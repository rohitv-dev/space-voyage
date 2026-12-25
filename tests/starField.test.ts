import { Data3DTexture, Texture, Vector2, Vector3, type WebGPURenderer } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { expect, it } from 'vitest';
import { StarField } from '../src/render/sky/StarField';

it('sends all of a home\'s stars even if one changes before they are sent', () => {
  const vector = () => uniform(new Vector3());
  const camera = { now: { right: vector(), up: vector(), forward: vector() }, scale: uniform(new Vector2()), size: uniform(new Vector2()) };
  const renderer = { compute: () => {} } as unknown as WebGPURenderer;
  const field = new StarField(renderer, camera as never, { now: vector() } as never,
    { table: new Texture(), noise: new Data3DTexture() } as never, { data: new Float32Array(16), capacity: 2, count: 2 });
  const { source } = field as unknown as { source: { updateRanges: unknown[] } };
  field.refresh();
  field.changed(3);
  expect(source.updateRanges).toEqual([]);
  field.place();
  field.changed(3);
  expect(source.updateRanges).toEqual([{ start: 3, count: 1 }]);
});
