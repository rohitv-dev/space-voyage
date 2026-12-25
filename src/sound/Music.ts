import type { MusicMood } from './mood';

/**
 * Music of any kind. It is made with a context and a node to play into, and has a volume of its own between the two.
 */
export interface Music {
  start(): void;
  /** Changes over slowly. */
  setMood(mood: MusicMood): void;
  /** Fades out. It may be started again. */
  stop(): void;
  /** 0..1. */
  setVolume(volume: number): void;
  /** Arrange what is heard up to this time of the audio clock. Called often while playing. */
  update(until: number): void;
}

export type MakeMusic = (context: BaseAudioContext, out: AudioNode) => Music;
