/**
 * Test builds only: an audio worklet that sits in an audio graph after the node to be listened to
 * and tells the page the samples that pass, block by block.
 */

class OutputTap extends AudioWorkletProcessor {
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const [left, right] = inputs[0] ?? [];
    // The output is silent: the node only needs one to be pulled by the context.
    for (const channel of outputs[0] ?? []) channel.fill(0);
    if (left === undefined) return true;
    this.port.postMessage({
      frame: currentFrame,
      left: left.slice(),
      right: (right ?? left).slice(),
    });
    return true;
  }
}

registerProcessor('output-tap', OutputTap);
