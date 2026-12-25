import { array, vec4, vertexIndex } from 'three/tsl';
import type { MeshBasicNodeMaterial, Node, QuadMesh, WebGPURenderer, RenderTarget } from 'three/webgpu';

/** The vertex shader that QuadMesh draws with, to the letter. */
const corner = (of: number[]) => (array as unknown as (values: number[]) => ReturnType<typeof array>)(of).element(vertexIndex) as unknown as Node<'float'>;
const fullScreen = vec4(corner([-1, -1, 3]), corner([3, -1, -1]), 0, 1);

/**
 * Builds a full-screen quad's shader ahead, for the render target that is set. compileAsync alone does not know of the
 * vertex shader that QuadMesh draws with, so the first draw built the whole shader again, stalling.
 */
export function compileQuad(renderer: WebGPURenderer, quad: QuadMesh): Promise<unknown> {
  (quad.material as MeshBasicNodeMaterial).vertexNode = fullScreen;
  return renderer.compileAsync(quad, quad.camera);
}

/** The same for a quad that draws into this target, leaving none set. */
export function compileQuadFor(renderer: WebGPURenderer, target: RenderTarget, quad: QuadMesh): Promise<unknown> {
  renderer.setRenderTarget(target);
  const built = compileQuad(renderer, quad);
  renderer.setRenderTarget(null);
  return built;
}
