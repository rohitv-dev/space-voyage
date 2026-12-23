import { imagineStars } from './stars';

onmessage = ({ data: { count, seed } }: MessageEvent<{ count: number; seed: number }>) => {
  const stars = imagineStars(count, seed);
  postMessage(stars, { transfer: [stars.data.buffer] });
};
