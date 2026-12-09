import { VinylRenderer, TransportControl } from './vinyl-renderer';

declare const sampleRate: number;
declare class AudioWorkletProcessor { readonly port: MessagePort; }
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

class VinylProcessor extends AudioWorkletProcessor {
  private readonly renderer = new VinylRenderer(sampleRate);
  private generation = 0;
  private frames = 0;
  constructor() {
    super();
    this.port.onmessage = ({ data }) => {
      if (data.type === 'track') {
        this.generation = data.generation;
        this.renderer.load(data.left, data.right, data.sampleRate);
      } else if (data.type === 'control') this.renderer.update(data.control as TransportControl);
    };
  }
  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const [left, right] = outputs[0];
    this.renderer.process(left, right);
    this.frames += left.length;
    if (this.frames >= sampleRate / 60) {
      this.frames = 0;
      this.port.postMessage({ generation: this.generation, revision: this.renderer.revision,
        position: this.renderer.position, speed: this.renderer.speed, advance: this.renderer.advance,
        ended: this.renderer.ended, rampRemaining: this.renderer.rampRemaining,
        underruns: this.renderer.underruns, keyLockBypassed: this.renderer.keyLockBypassed });
      this.renderer.advance = 0;
    }
    return true;
  }
}
registerProcessor('vinyl-renderer', VinylProcessor);
