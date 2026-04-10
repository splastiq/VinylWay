export const RPM = 33.3333333333;
export const REVOLUTION_SECONDS = 60 / RPM;
export const MAX_SCRATCH_SPEED = 6;
export const MIN_DRAG_RADIUS = 36;
export const PITCH_RANGE_PERCENT = 100;
export const SEEK_SMOOTHING_SAMPLES = 48;

export interface InternalState {
  audioContext: AudioContext | null;
  processor: ScriptProcessorNode | null;
  masterGain: GainNode | null;
  buffer: AudioBuffer | null;
  playhead: number;
  targetSpeed: number;
  renderSpeed: number;
  isPlaying: boolean;
  isDragging: boolean;
  shouldResumeAfterDrag: boolean;
  activePointerId: number | null;
  lastDragAngle: number;
  lastDragTime: number;
  dragVelocity: number;
  pitchPercent: number;
  pitchPointerId: number | null;
  visualRotation: number;
  lastVisualPlayhead: number;
  seekSmoothingSamples: number;
  lastOutputLeft: number;
  lastOutputRight: number;
  demoBuffer: AudioBuffer | null;
  rafId: number;
}
