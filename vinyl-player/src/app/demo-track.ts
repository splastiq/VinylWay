// Pure function — no Angular dependencies

const DEMO_BPM = 102;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function midiToHz(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12);
}

function panToGains(pan: number): { left: number; right: number } {
  const angle = ((clamp(pan, -1, 1) + 1) * Math.PI) / 4;
  return { left: Math.cos(angle), right: Math.sin(angle) };
}

function createSeededRandom(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let temp = Math.imul(value ^ (value >>> 15), value | 1);
    temp ^= temp + Math.imul(temp ^ (temp >>> 7), temp | 61);
    return ((temp ^ (temp >>> 14)) >>> 0) / 4294967296;
  };
}

export function createDemoTrackBuffer(
  audioContext: AudioContext,
  cached: AudioBuffer | null,
): AudioBuffer {
  if (cached) return cached;

  const sampleRate = audioContext.sampleRate;
  const beat = 60 / DEMO_BPM;
  const bar = beat * 4;
  const duration = bar * 8;
  const frameCount = Math.floor(duration * sampleRate);
  const buffer = audioContext.createBuffer(2, frameCount, sampleRate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const random = createSeededRandom(27);

  function addMono(
    start: number,
    noteDuration: number,
    renderer: (time: number, frame: number, total: number) => number,
    gain = 1,
    pan = 0,
  ) {
    const startFrame = Math.max(0, Math.floor(start * sampleRate));
    const totalFrames = Math.max(1, Math.floor(noteDuration * sampleRate));
    const endFrame = Math.min(frameCount, startFrame + totalFrames);
    const { left: lg, right: rg } = panToGains(pan);
    for (let f = startFrame; f < endFrame; f++) {
      const time = (f - startFrame) / sampleRate;
      const sample = renderer(time, f - startFrame, totalFrames) * gain;
      left[f] += sample * lg;
      right[f] += sample * rg;
    }
  }

  function addKick(start: number, accent = 1) {
    let phase = 0;
    addMono(start, 0.46, (time) => {
      const pitch = 172 * Math.exp(-time * 10.5) + 42;
      phase += (Math.PI * 2 * pitch) / sampleRate;
      const body = Math.sin(phase) * Math.exp(-time * 8.6);
      const click = (1 - Math.min(1, time / 0.008)) * 0.22;
      return (body + click) * accent;
    }, 0.95);
  }

  function addSnare(start: number, accent = 1) {
    let phase = 0;
    addMono(start, 0.24, (time) => {
      phase += (Math.PI * 2 * 196) / sampleRate;
      const noise = (random() * 2 - 1) * Math.exp(-time * 24);
      const body = Math.sin(phase) * Math.exp(-time * 16);
      return (noise * 0.88 + body * 0.24) * accent;
    }, 0.52);
  }

  function addHat(start: number, open = false, pan = 0.25) {
    const dur = open ? 0.18 : 0.065;
    const noiseMix = open ? 0.22 : 0.17;
    addMono(start, dur, (time) => {
      const envelope = Math.exp(-time * (open ? 22 : 58));
      const brightNoise = random() * 2 - 1;
      const metallic = Math.sin(time * 11000) * 0.35 + Math.sin(time * 8100) * 0.2;
      return (brightNoise * 0.72 + metallic * 0.28) * envelope;
    }, noiseMix, pan);
  }

  function addBass(start: number, note: number, beatsLong = 0.5) {
    const dur = beat * beatsLong;
    const freq = midiToHz(note);
    let pFund = 0, pHarm = 0;
    addMono(start, dur, (time) => {
      pFund += (Math.PI * 2 * freq) / sampleRate;
      pHarm += (Math.PI * 2 * freq * 2) / sampleRate;
      const attack = Math.min(1, time / 0.012);
      const releaseStart = Math.max(0, dur - 0.1);
      const release = 1 - clamp((time - releaseStart) / 0.1, 0, 1);
      const tri = (2 / Math.PI) * Math.asin(Math.sin(pFund));
      return (tri * 0.84 + Math.sin(pHarm) * 0.21) * attack * release * Math.exp(-time * 1.4);
    }, 0.36, -0.12);
  }

  function addChord(start: number, notes: number[], barsLong = 1) {
    const dur = bar * barsLong;
    const pans = [-0.36, 0, 0.34];
    notes.forEach((note, idx) => {
      const freq = midiToHz(note);
      let p = 0, pU = 0;
      addMono(start, dur, (time) => {
        p += (Math.PI * 2 * freq) / sampleRate;
        pU += (Math.PI * 2 * freq * 1.5) / sampleRate;
        const attack = Math.min(1, time / 0.35);
        const releaseStart = Math.max(0, dur - 0.45);
        const release = 1 - clamp((time - releaseStart) / 0.45, 0, 1);
        return (Math.sin(p) * 0.8 + Math.sin(pU) * 0.2) * attack * release;
      }, 0.08, pans[idx % pans.length]);
    });
  }

  function addLead(start: number, note: number, beatsLong = 0.5, pan = 0.3) {
    const dur = beat * beatsLong;
    const freq = midiToHz(note);
    let p = 0, pH = 0;
    addMono(start, dur, (time) => {
      p += (Math.PI * 2 * freq) / sampleRate;
      pH += (Math.PI * 2 * freq * 2.01) / sampleRate;
      return (Math.sin(p) + Math.sin(pH) * 0.28) * Math.min(1, time / 0.01) * Math.exp(-time * 6.8);
    }, 0.14, pan);
  }

  for (let b = 0; b < 8; b++) {
    const bs = b * bar;
    addKick(bs, 1);
    addKick(bs + beat, 0.76);
    addKick(bs + beat * 2, 0.96);
    addKick(bs + beat * 3.5, 0.68);
    addSnare(bs + beat, 0.95);
    addSnare(bs + beat * 3, 1);
    for (let step = 0; step < 8; step++) {
      addHat(bs + step * beat * 0.5, step === 7, step % 2 === 0 ? 0.22 : -0.18);
    }
  }

  const bassPatterns: (number | null)[][] = [
    [36, null, 36, 38, 43, null, 38, 34],
    [36, null, 36, 38, 43, 46, 43, 38],
    [41, null, 41, 38, 36, null, 34, 36],
    [34, null, 34, 36, 38, 41, 34, 31],
  ];
  const chordProg = [[48, 55, 60], [46, 53, 58], [41, 48, 53], [43, 50, 55]];

  for (let b = 0; b < 8; b++) {
    const bs = b * bar;
    addChord(bs, chordProg[b % 4], 1);
    bassPatterns[b % 4].forEach((note, step) => {
      if (note !== null) addBass(bs + step * beat * 0.5, note, step % 3 === 0 ? 0.75 : 0.5);
    });
  }

  const leadPhrase = [
    { step: 1, note: 72, length: 0.5, pan: 0.24 },
    { step: 3, note: 74, length: 0.5, pan: -0.2 },
    { step: 6, note: 79, length: 0.75, pan: 0.28 },
    { step: 9, note: 77, length: 0.5, pan: -0.24 },
    { step: 11, note: 74, length: 0.5, pan: 0.18 },
    { step: 14, note: 72, length: 1, pan: -0.15 },
  ];
  for (let section = 0; section < 4; section++) {
    const ss = section * bar * 2;
    leadPhrase.forEach(({ step, note, length, pan }) => addLead(ss + step * beat * 0.5, note, length, pan));
  }

  const fadeFrames = Math.floor(sampleRate * 0.03);
  for (let f = 0; f < frameCount; f++) {
    let fade = 1;
    if (f < fadeFrames) fade = f / fadeFrames;
    else if (f > frameCount - fadeFrames) fade = (frameCount - f) / fadeFrames;
    left[f] = Math.tanh(left[f] * 1.35) * 0.78 * fade;
    right[f] = Math.tanh(right[f] * 1.35) * 0.78 * fade;
  }

  return buffer;
}
