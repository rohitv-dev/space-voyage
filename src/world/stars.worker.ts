import { imagineStars } from './stars';

onmessage = ({ data: { count, seed, ticket } }: MessageEvent<{ count: number; seed: number; ticket: number }>) => {
  const made = imagineStars(count, seed);
  postMessage({ ticket, made }, { transfer: [made.data.buffer] });
};
