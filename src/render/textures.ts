import { HalfFloatType, StorageTexture, type TextureDataType } from 'three/webgpu';

/** A picture that compute passes can write to. */
export function storageTexture(width = 1, height = 1, type: TextureDataType = HalfFloatType): StorageTexture {
  const result = new StorageTexture(width, height);
  result.type = type;
  result.generateMipmaps = false;
  return result;
}
