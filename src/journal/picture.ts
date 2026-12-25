import { LONGEST_PICTURE } from './entries';

const WIDTH = 640, HEIGHT = 360, QUALITY = 0.85;

/** The middle of a picture that fills 16:9. */
export function crop(width: number, height: number): { x: number; y: number; width: number; height: number } {
  const wide = Math.min(width, (height * WIDTH) / HEIGHT), high = Math.min(height, (width * HEIGHT) / WIDTH);
  return { x: (width - wide) / 2, y: (height - high) / 2, width: wide, height: high };
}

/** A frame as the small picture a page keeps: a WebP data URL, or JPEG where WebP cannot be made. Closes the bitmap. */
export async function shrink(bitmap: ImageBitmap): Promise<string> {
  let canvas: OffscreenCanvas;
  try {
    await new Promise((next) => setTimeout(next)); // not in the task of the frame
    canvas = new OffscreenCanvas(WIDTH, HEIGHT);
    const context = canvas.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    const { x, y, width, height } = crop(bitmap.width, bitmap.height);
    context.drawImage(bitmap, x, y, width, height, 0, 0, WIDTH, HEIGHT);
  } finally {
    bitmap.close();
  }
  let blob = await canvas.convertToBlob({ type: 'image/webp', quality: QUALITY });
  // Safari makes a PNG instead.
  if (blob.type !== 'image/webp') blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: QUALITY });
  if (blob.type !== 'image/webp' && blob.type !== 'image/jpeg') throw new Error('The picture was not made as WebP or JPEG');
  const url = await new Promise<string>((done, failed) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => failed(reader.error);
    reader.readAsDataURL(blob);
  });
  // A longer one would be refused when read back.
  if (url.length > LONGEST_PICTURE) throw new Error('The picture is too large');
  return url;
}
