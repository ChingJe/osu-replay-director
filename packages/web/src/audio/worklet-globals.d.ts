/**
 * The globals of the audio worklet scope (where the files that `?worker&url` loads into an audio
 * context run), which the DOM library does not describe.
 */

declare const currentTime: number;
declare const currentFrame: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;
