import { CustomBlending, OneFactor, ZeroFactor } from 'three/webgpu';

/** A material laid over the picture: its light adds up, and alpha, which says how much glow may show, stays as it is. */
export const ADDED_LIGHT = {
  transparent: true, depthTest: false, depthWrite: false,
  blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
} as const;
