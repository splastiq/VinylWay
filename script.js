const RPM = 33.3333333333;
const REVOLUTION_SECONDS = 60 / RPM;
const MAX_SCRATCH_SPEED = 6;
const MIN_DRAG_RADIUS = 36;
const PITCH_RANGE_PERCENT = 16;
const SEEK_SMOOTHING_SAMPLES = 48;

const vinyl = document.getElementById("vinyl");
const fileInput = document.getElementById("fileInput");
const demoButton = document.getElementById("demoButton");
const pitchTrack = document.getElementById("pitchTrack");
const pitchThumb = document.getElementById("pitchThumb");
const pitchValueLabel = document.getElementById("pitchValue");
const playButton = document.getElementById("playButton");
const rewindButton = document.getElementById("rewindButton");
const trackName = document.getElementById("trackName");
const trackState = document.getElementById("trackState");
const currentTimeLabel = document.getElementById("currentTime");
const durationTimeLabel = document.getElementById("durationTime");
const progressFill = document.getElementById("progressFill");

const playerState = {
  audioContext: null,
  processor: null,
  masterGain: null,
  buffer: null,
  playhead: 0,
  targetSpeed: 0,
  renderSpeed: 0,
  isPlaying: false,
  isDragging: false,
  shouldResumeAfterDrag: false,
  activePointerId: null,
  lastDragAngle: 0,
  lastDragTime: 0,
  dragVelocity: 0,
  pitchPercent: 0,
  pitchPointerId: null,
  visualRotation: 0,
  lastVisualPlayhead: 0,
  seekSmoothingSamples: 0,
  lastOutputLeft: 0,
  lastOutputRight: 0,
  demoBuffer: null,
  rafId: 0,
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }

  const totalSeconds = Math.floor(seconds);
  const minutes = Math.floor(totalSeconds / 60);
  const remainder = totalSeconds % 60;
  return `${minutes}:${String(remainder).padStart(2, "0")}`;
}

function normalizeAngleDelta(delta) {
  let angle = delta;
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

function getDiscMetrics() {
  const rect = vinyl.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  return { rect, centerX, centerY };
}

function getPointerAngle(event) {
  const { centerX, centerY } = getDiscMetrics();
  const dx = event.clientX - centerX;
  const dy = event.clientY - centerY;
  const radius = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  return { angle, radius };
}

function getDuration() {
  return playerState.buffer ? playerState.buffer.duration : 0;
}

function getBasePlaybackSpeed() {
  return 1 + playerState.pitchPercent / 100;
}

function cubicSample(channel, position) {
  const lastIndex = channel.length - 1;
  const baseIndex = Math.floor(position);
  const fraction = position - baseIndex;
  const y0 = channel[clamp(baseIndex - 1, 0, lastIndex)];
  const y1 = channel[clamp(baseIndex, 0, lastIndex)];
  const y2 = channel[clamp(baseIndex + 1, 0, lastIndex)];
  const y3 = channel[clamp(baseIndex + 2, 0, lastIndex)];

  return (
    0.5 *
    ((2 * y1) +
      (-y0 + y2) * fraction +
      (2 * y0 - 5 * y1 + 4 * y2 - y3) * fraction * fraction +
      (-y0 + 3 * y1 - 3 * y2 + y3) * fraction * fraction * fraction)
  );
}

function scheduleSeekSmoothing() {
  playerState.seekSmoothingSamples = SEEK_SMOOTHING_SAMPLES;
}

function midiToHz(note) {
  return 440 * Math.pow(2, (note - 69) / 12);
}

function panToGains(pan) {
  const angle = ((clamp(pan, -1, 1) + 1) * Math.PI) / 4;
  return {
    left: Math.cos(angle),
    right: Math.sin(angle),
  };
}

function createSeededRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let temp = Math.imul(value ^ (value >>> 15), value | 1);
    temp ^= temp + Math.imul(temp ^ (temp >>> 7), temp | 61);
    return ((temp ^ (temp >>> 14)) >>> 0) / 4294967296;
  };
}

function createDemoTrackBuffer(audioContext) {
  if (playerState.demoBuffer) {
    return playerState.demoBuffer;
  }

  const sampleRate = audioContext.sampleRate;
  const bpm = 102;
  const beat = 60 / bpm;
  const bar = beat * 4;
  const duration = bar * 8;
  const frameCount = Math.floor(duration * sampleRate);
  const buffer = audioContext.createBuffer(2, frameCount, sampleRate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const random = createSeededRandom(27);

  function addMono(start, noteDuration, renderer, gain = 1, pan = 0) {
    const startFrame = Math.max(0, Math.floor(start * sampleRate));
    const totalFrames = Math.max(1, Math.floor(noteDuration * sampleRate));
    const endFrame = Math.min(frameCount, startFrame + totalFrames);
    const { left: leftGain, right: rightGain } = panToGains(pan);

    for (let frame = startFrame; frame < endFrame; frame += 1) {
      const time = (frame - startFrame) / sampleRate;
      const sample = renderer(time, frame - startFrame, totalFrames) * gain;
      left[frame] += sample * leftGain;
      right[frame] += sample * rightGain;
    }
  }

  function addKick(start, accent = 1) {
    const durationSeconds = 0.46;
    let phase = 0;

    addMono(
      start,
      durationSeconds,
      (time) => {
        const pitch = 172 * Math.exp(-time * 10.5) + 42;
        phase += (Math.PI * 2 * pitch) / sampleRate;
        const body = Math.sin(phase) * Math.exp(-time * 8.6);
        const click = (1 - Math.min(1, time / 0.008)) * 0.22;
        return (body + click) * accent;
      },
      0.95
    );
  }

  function addSnare(start, accent = 1) {
    const durationSeconds = 0.24;
    let phase = 0;

    addMono(
      start,
      durationSeconds,
      (time) => {
        phase += (Math.PI * 2 * 196) / sampleRate;
        const noise = (random() * 2 - 1) * Math.exp(-time * 24);
        const body = Math.sin(phase) * Math.exp(-time * 16);
        return (noise * 0.88 + body * 0.24) * accent;
      },
      0.52
    );
  }

  function addHat(start, open = false, pan = 0.25) {
    const durationSeconds = open ? 0.18 : 0.065;
    const noiseMix = open ? 0.22 : 0.17;

    addMono(
      start,
      durationSeconds,
      (time) => {
        const envelope = Math.exp(-time * (open ? 22 : 58));
        const brightNoise = random() * 2 - 1;
        const metallic = Math.sin(time * 11000) * 0.35 + Math.sin(time * 8100) * 0.2;
        return (brightNoise * 0.72 + metallic * 0.28) * envelope;
      },
      noiseMix,
      pan
    );
  }

  function addBass(start, note, beatsLong = 0.5) {
    const durationSeconds = beat * beatsLong;
    const frequency = midiToHz(note);
    let phaseFund = 0;
    let phaseHarm = 0;

    addMono(
      start,
      durationSeconds,
      (time) => {
        phaseFund += (Math.PI * 2 * frequency) / sampleRate;
        phaseHarm += (Math.PI * 2 * frequency * 2) / sampleRate;
        const attack = Math.min(1, time / 0.012);
        const releaseStart = Math.max(0, durationSeconds - 0.1);
        const release = 1 - clamp((time - releaseStart) / 0.1, 0, 1);
        const triangle = (2 / Math.PI) * Math.asin(Math.sin(phaseFund));
        const harmonic = Math.sin(phaseHarm) * 0.21;
        return (triangle * 0.84 + harmonic) * attack * release * Math.exp(-time * 1.4);
      },
      0.36,
      -0.12
    );
  }

  function addChord(start, notes, barsLong = 1) {
    const durationSeconds = bar * barsLong;
    const pans = [-0.36, 0, 0.34];

    notes.forEach((note, index) => {
      const frequency = midiToHz(note);
      let phase = 0;
      let phaseUpper = 0;

      addMono(
        start,
        durationSeconds,
        (time) => {
          phase += (Math.PI * 2 * frequency) / sampleRate;
          phaseUpper += (Math.PI * 2 * frequency * 1.5) / sampleRate;
          const attack = Math.min(1, time / 0.35);
          const releaseStart = Math.max(0, durationSeconds - 0.45);
          const release = 1 - clamp((time - releaseStart) / 0.45, 0, 1);
          const layer = Math.sin(phase) * 0.8 + Math.sin(phaseUpper) * 0.2;
          return layer * attack * release;
        },
        0.08,
        pans[index % pans.length]
      );
    });
  }

  function addLead(start, note, beatsLong = 0.5, pan = 0.3) {
    const durationSeconds = beat * beatsLong;
    const frequency = midiToHz(note);
    let phase = 0;
    let phaseHarm = 0;

    addMono(
      start,
      durationSeconds,
      (time) => {
        phase += (Math.PI * 2 * frequency) / sampleRate;
        phaseHarm += (Math.PI * 2 * frequency * 2.01) / sampleRate;
        const attack = Math.min(1, time / 0.01);
        const release = Math.exp(-time * 6.8);
        return (Math.sin(phase) + Math.sin(phaseHarm) * 0.28) * attack * release;
      },
      0.14,
      pan
    );
  }

  for (let barIndex = 0; barIndex < 8; barIndex += 1) {
    const barStart = barIndex * bar;

    addKick(barStart, 1);
    addKick(barStart + beat, 0.76);
    addKick(barStart + beat * 2, 0.96);
    addKick(barStart + beat * 3.5, 0.68);

    addSnare(barStart + beat, 0.95);
    addSnare(barStart + beat * 3, 1);

    for (let step = 0; step < 8; step += 1) {
      const time = barStart + step * beat * 0.5;
      const isOpenHat = step === 7;
      const pan = step % 2 === 0 ? 0.22 : -0.18;
      addHat(time, isOpenHat, pan);
    }
  }

  const bassPatterns = [
    [36, null, 36, 38, 43, null, 38, 34],
    [36, null, 36, 38, 43, 46, 43, 38],
    [41, null, 41, 38, 36, null, 34, 36],
    [34, null, 34, 36, 38, 41, 34, 31],
  ];

  const chordProgression = [
    [48, 55, 60],
    [46, 53, 58],
    [41, 48, 53],
    [43, 50, 55],
  ];

  for (let barIndex = 0; barIndex < 8; barIndex += 1) {
    const barStart = barIndex * bar;
    const bassPattern = bassPatterns[barIndex % bassPatterns.length];
    const chordNotes = chordProgression[barIndex % chordProgression.length];

    addChord(barStart, chordNotes, 1);

    bassPattern.forEach((note, step) => {
      if (note === null) {
        return;
      }
      addBass(barStart + step * beat * 0.5, note, step % 3 === 0 ? 0.75 : 0.5);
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

  for (let section = 0; section < 4; section += 1) {
    const sectionStart = section * bar * 2;
    leadPhrase.forEach(({ step, note, length, pan }) => {
      addLead(sectionStart + step * beat * 0.5, note, length, pan);
    });
  }

  const fadeFrames = Math.floor(sampleRate * 0.03);
  for (let frame = 0; frame < frameCount; frame += 1) {
    let fade = 1;
    if (frame < fadeFrames) {
      fade = frame / fadeFrames;
    } else if (frame > frameCount - fadeFrames) {
      fade = (frameCount - frame) / fadeFrames;
    }

    left[frame] = Math.tanh(left[frame] * 1.35) * 0.78 * fade;
    right[frame] = Math.tanh(right[frame] * 1.35) * 0.78 * fade;
  }

  playerState.demoBuffer = buffer;
  return buffer;
}

function applyLoadedBuffer(buffer, name, statusText) {
  playerState.buffer = buffer;
  playerState.playhead = 0;
  playerState.targetSpeed = 0;
  playerState.renderSpeed = 0;
  playerState.isPlaying = false;
  playerState.isDragging = false;
  playerState.dragVelocity = 0;
  playerState.visualRotation = 0;
  playerState.lastVisualPlayhead = 0;
  playerState.seekSmoothingSamples = 0;
  playerState.lastOutputLeft = 0;
  playerState.lastOutputRight = 0;

  trackName.textContent = name;
  setStatus(statusText);
  syncButtons();
  syncLabels();
}

function syncPitchControl() {
  const position = (playerState.pitchPercent + PITCH_RANGE_PERCENT) / (PITCH_RANGE_PERCENT * 2);
  pitchThumb.style.top = `${position * 100}%`;
  pitchTrack.setAttribute("aria-valuenow", playerState.pitchPercent.toFixed(1));
  pitchTrack.setAttribute(
    "aria-valuetext",
    `${playerState.pitchPercent >= 0 ? "+" : ""}${playerState.pitchPercent.toFixed(1)} percent`
  );
  pitchValueLabel.textContent = `${playerState.pitchPercent >= 0 ? "+" : ""}${playerState.pitchPercent.toFixed(1)}%`;
}

function setPitchPercent(value) {
  playerState.pitchPercent = clamp(value, -PITCH_RANGE_PERCENT, PITCH_RANGE_PERCENT);

  if (playerState.isPlaying && !playerState.isDragging) {
    playerState.targetSpeed = getBasePlaybackSpeed();
  }

  syncPitchControl();
}

function updatePitchFromPointer(clientY) {
  const rect = pitchTrack.getBoundingClientRect();
  const ratio = clamp((clientY - rect.top) / rect.height, 0, 1);
  const pitch = ratio * PITCH_RANGE_PERCENT * 2 - PITCH_RANGE_PERCENT;
  setPitchPercent(pitch);
}

function syncButtons() {
  const hasTrack = Boolean(playerState.buffer);
  playButton.disabled = !hasTrack;
  rewindButton.disabled = !hasTrack;
  const playIcon = document.getElementById("playIcon");
  if (playIcon) {
    playIcon.className = playerState.isPlaying ? "bi bi-pause-fill" : "bi bi-play-fill";
  }
}

function syncLabels() {
  const duration = getDuration();
  const playhead = clamp(playerState.playhead, 0, duration || 0);

  currentTimeLabel.textContent = formatTime(playhead);
  durationTimeLabel.textContent = formatTime(duration);

  const progress = duration > 0 ? (playhead / duration) * 100 : 0;
  progressFill.style.width = `${progress}%`;

  const deltaPlayhead = playhead - playerState.lastVisualPlayhead;
  playerState.visualRotation += (deltaPlayhead / REVOLUTION_SECONDS) * 360;
  playerState.lastVisualPlayhead = playhead;

  vinyl.style.transform = `rotate(${playerState.visualRotation}deg)`;
  vinyl.classList.toggle("is-touching", playerState.isDragging);
}

function setStatus(text) {
  trackState.textContent = text;
}

async function ensureAudioGraph() {
  if (playerState.audioContext) {
    if (playerState.audioContext.state === "suspended") {
      await playerState.audioContext.resume();
    }
    return;
  }

  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    throw new Error("Web Audio API недоступен в этом браузере.");
  }

  const audioContext = new AudioContextClass({ latencyHint: "interactive" });
  const processor = audioContext.createScriptProcessor(1024, 0, 2);
  const masterGain = audioContext.createGain();

  processor.onaudioprocess = (event) => {
    const outputLeft = event.outputBuffer.getChannelData(0);
    const outputRight = event.outputBuffer.getChannelData(1);
    outputLeft.fill(0);
    outputRight.fill(0);

    const buffer = playerState.buffer;
    if (!buffer) {
      playerState.renderSpeed = 0;
      return;
    }

    const duration = buffer.duration;
    const sourceRate = buffer.sampleRate;
    const left = buffer.getChannelData(0);
    const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;

    let playhead = playerState.playhead;
    let renderSpeed = playerState.renderSpeed;
    const speedStep = (playerState.targetSpeed - renderSpeed) / outputLeft.length;

    for (let i = 0; i < outputLeft.length; i += 1) {
      renderSpeed += speedStep;

      if ((playhead <= 0 && renderSpeed < 0) || (playhead >= duration && renderSpeed > 0)) {
        renderSpeed = 0;
      }

      const moving = Math.abs(renderSpeed) > 0.0001;
      if (!moving || playhead < 0 || playhead > duration) {
        outputLeft[i] = 0;
        outputRight[i] = 0;
        playerState.lastOutputLeft = 0;
        playerState.lastOutputRight = 0;
        continue;
      }

      const position = playhead * sourceRate;
      const amplitude = Math.min(1, Math.pow(Math.abs(renderSpeed), 0.35));
      const sampleLeft = cubicSample(left, position) * amplitude;
      const sampleRight = cubicSample(right, position) * amplitude;

      let finalLeft = sampleLeft;
      let finalRight = sampleRight;
      if (playerState.seekSmoothingSamples > 0) {
        const blend = 1 - playerState.seekSmoothingSamples / SEEK_SMOOTHING_SAMPLES;
        finalLeft = playerState.lastOutputLeft + (sampleLeft - playerState.lastOutputLeft) * blend;
        finalRight = playerState.lastOutputRight + (sampleRight - playerState.lastOutputRight) * blend;
        playerState.seekSmoothingSamples -= 1;
      }

      outputLeft[i] = finalLeft;
      outputRight[i] = finalRight;
      playerState.lastOutputLeft = finalLeft;
      playerState.lastOutputRight = finalRight;

      playhead += renderSpeed / audioContext.sampleRate;
      playhead = clamp(playhead, 0, duration);
    }

    const reachedEnd = playhead >= duration && playerState.targetSpeed > 0.001 && !playerState.isDragging;
    if (reachedEnd) {
      playerState.isPlaying = false;
      playerState.targetSpeed = 0;
      renderSpeed = 0;
      setStatus("Трек завершен");
      syncButtons();
    }

    playerState.playhead = playhead;
    playerState.renderSpeed = renderSpeed;
  };

  processor.connect(masterGain);
  masterGain.connect(audioContext.destination);

  playerState.audioContext = audioContext;
  playerState.processor = processor;
  playerState.masterGain = masterGain;

  if (audioContext.state === "suspended") {
    await audioContext.resume();
  }
}

async function loadTrack(file) {
  await ensureAudioGraph();
  const bytes = await file.arrayBuffer();
  const decoded = await playerState.audioContext.decodeAudioData(bytes.slice(0));
  applyLoadedBuffer(decoded, file.name, "Трек загружен, готов к воспроизведению");
}

async function loadDemoTrack() {
  await ensureAudioGraph();

  if (playerState.demoBuffer) {
    applyLoadedBuffer(playerState.demoBuffer, "scratch_tool.mp3", "Демо-трек готов");
    fileInput.value = "";
    return;
  }

  const response = await fetch("scratch_tool.mp3");
  const bytes = await response.arrayBuffer();
  const decoded = await playerState.audioContext.decodeAudioData(bytes);
  playerState.demoBuffer = decoded;
  applyLoadedBuffer(decoded, "scratch_tool.mp3", "Демо-трек готов");
  fileInput.value = "";
}

async function togglePlayback() {
  if (!playerState.buffer) {
    return;
  }

  await ensureAudioGraph();

  if (!playerState.isPlaying && playerState.playhead >= getDuration()) {
    playerState.playhead = 0;
    playerState.lastVisualPlayhead = 0;
    scheduleSeekSmoothing();
  }

  playerState.isPlaying = !playerState.isPlaying;
  if (!playerState.isDragging) {
    playerState.targetSpeed = playerState.isPlaying ? getBasePlaybackSpeed() : 0;
  }

  if (playerState.isPlaying) {
    setStatus("Воспроизведение");
  } else {
    setStatus("Пауза");
  }

  syncButtons();
}

function rewindToStart() {
  if (!playerState.buffer) {
    return;
  }

  playerState.playhead = 0;
  playerState.renderSpeed = 0;
  playerState.visualRotation = 0;
  playerState.lastVisualPlayhead = 0;
  playerState.targetSpeed = playerState.isPlaying && !playerState.isDragging ? getBasePlaybackSpeed() : 0;
  scheduleSeekSmoothing();
  setStatus(playerState.isPlaying ? "Воспроизведение с начала" : "Головка в начале");
  syncLabels();
}

function beginDrag(event) {
  if (!playerState.buffer) {
    return;
  }

  const { angle, radius } = getPointerAngle(event);
  if (radius < MIN_DRAG_RADIUS) {
    return;
  }

  playerState.isDragging = true;
  playerState.shouldResumeAfterDrag = playerState.isPlaying;
  playerState.activePointerId = event.pointerId;
  playerState.lastDragAngle = angle;
  playerState.lastDragTime = performance.now();
  playerState.dragVelocity = 0;
  playerState.targetSpeed = 0;

  vinyl.setPointerCapture(event.pointerId);
  setStatus("Ручное управление пластинкой");
  syncLabels();
}

function updateDrag(event) {
  if (!playerState.isDragging || event.pointerId !== playerState.activePointerId) {
    return;
  }

  const { angle, radius } = getPointerAngle(event);
  if (radius < MIN_DRAG_RADIUS) {
    playerState.targetSpeed = 0;
    return;
  }

  const now = performance.now();
  const elapsed = Math.max((now - playerState.lastDragTime) / 1000, 0.008);
  // In screen coordinates, atan2 grows clockwise because Y points downward.
  const deltaClockwise = normalizeAngleDelta(angle - playerState.lastDragAngle);
  const deltaSeconds = (deltaClockwise / (Math.PI * 2)) * REVOLUTION_SECONDS;

  playerState.playhead = clamp(playerState.playhead + deltaSeconds, 0, getDuration());
  scheduleSeekSmoothing();

  const instantaneousSpeed = clamp(deltaSeconds / elapsed, -MAX_SCRATCH_SPEED, MAX_SCRATCH_SPEED);
  playerState.dragVelocity = playerState.dragVelocity * 0.54 + instantaneousSpeed * 0.46;
  playerState.targetSpeed = playerState.dragVelocity;
  playerState.lastDragAngle = angle;
  playerState.lastDragTime = now;

  const speedLabel =
    Math.abs(playerState.dragVelocity) < 0.12
      ? "Пластинка удерживается"
      : playerState.dragVelocity > 0
        ? "Скраб вперед"
        : "Скраб назад";
  setStatus(speedLabel);
}

function endDrag(event) {
  if (!playerState.isDragging || event.pointerId !== playerState.activePointerId) {
    return;
  }

  if (vinyl.hasPointerCapture(event.pointerId)) {
    vinyl.releasePointerCapture(event.pointerId);
  }

  playerState.isDragging = false;
  playerState.activePointerId = null;
  playerState.dragVelocity = 0;
  playerState.targetSpeed = playerState.shouldResumeAfterDrag ? getBasePlaybackSpeed() : 0;
  playerState.isPlaying = playerState.shouldResumeAfterDrag;

  setStatus(playerState.isPlaying ? "Воспроизведение" : "Пауза");
  syncButtons();
  syncLabels();
}

function animate() {
  if (playerState.isDragging) {
    const idleSeconds = (performance.now() - playerState.lastDragTime) / 1000;
    if (idleSeconds > 0.045) {
      playerState.dragVelocity *= 0.72;
      if (Math.abs(playerState.dragVelocity) < 0.015) {
        playerState.dragVelocity = 0;
      }
      playerState.targetSpeed = playerState.dragVelocity;
    }
  }

  syncLabels();
  playerState.rafId = requestAnimationFrame(animate);
}

fileInput.addEventListener("change", async (event) => {
  const [file] = event.target.files || [];
  if (!file) {
    return;
  }

  trackName.textContent = "Загрузка...";
  setStatus("Декодирование аудио");

  try {
    await loadTrack(file);
  } catch (error) {
    console.error(error);
    playerState.buffer = null;
    playerState.isPlaying = false;
    playerState.targetSpeed = 0;
    playerState.renderSpeed = 0;
    trackName.textContent = "Ошибка загрузки";
    setStatus("Не удалось декодировать этот файл");
    syncButtons();
    syncLabels();
  }
});

demoButton.addEventListener("click", async () => {
  trackName.textContent = "Загрузка демо...";
  setStatus("Загрузка scratch_tool.mp3");

  try {
    await loadDemoTrack();
  } catch (error) {
    console.error(error);
    playerState.buffer = null;
    playerState.isPlaying = false;
    playerState.targetSpeed = 0;
    playerState.renderSpeed = 0;
    trackName.textContent = "Ошибка демо";
    setStatus("Не удалось загрузить scratch_tool.mp3");
    syncButtons();
    syncLabels();
  }
});

pitchTrack.addEventListener("pointerdown", (event) => {
  playerState.pitchPointerId = event.pointerId;
  pitchTrack.setPointerCapture(event.pointerId);
  updatePitchFromPointer(event.clientY);
});

pitchTrack.addEventListener("pointermove", (event) => {
  if (event.pointerId !== playerState.pitchPointerId) {
    return;
  }

  updatePitchFromPointer(event.clientY);
});

function releasePitchPointer(event) {
  if (event.pointerId !== playerState.pitchPointerId) {
    return;
  }

  if (pitchTrack.hasPointerCapture(event.pointerId)) {
    pitchTrack.releasePointerCapture(event.pointerId);
  }

  playerState.pitchPointerId = null;
}

pitchTrack.addEventListener("pointerup", releasePitchPointer);
pitchTrack.addEventListener("pointercancel", releasePitchPointer);

pitchTrack.addEventListener("keydown", (event) => {
  const step = event.shiftKey ? 1 : 0.5;

  if (event.key === "ArrowUp") {
    event.preventDefault();
    setPitchPercent(playerState.pitchPercent - step);
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    setPitchPercent(playerState.pitchPercent + step);
  } else if (event.key === "Home") {
    event.preventDefault();
    setPitchPercent(-PITCH_RANGE_PERCENT);
  } else if (event.key === "End") {
    event.preventDefault();
    setPitchPercent(PITCH_RANGE_PERCENT);
  } else if (event.key === "0") {
    event.preventDefault();
    setPitchPercent(0);
  }
});

playButton.addEventListener("click", async () => {
  try {
    await togglePlayback();
  } catch (error) {
    console.error(error);
    setStatus("Браузер заблокировал запуск аудио");
  }
});

rewindButton.addEventListener("click", rewindToStart);

vinyl.addEventListener("pointerdown", async (event) => {
  try {
    await ensureAudioGraph();
    beginDrag(event);
  } catch (error) {
    console.error(error);
    setStatus("Не удалось инициализировать аудио");
  }
});

vinyl.addEventListener("pointermove", updateDrag);
vinyl.addEventListener("pointerup", endDrag);
vinyl.addEventListener("pointercancel", endDrag);
vinyl.addEventListener("lostpointercapture", (event) => {
  if (playerState.isDragging && event.pointerId === playerState.activePointerId) {
    endDrag(event);
  }
});

syncButtons();
syncPitchControl();
syncLabels();
playerState.rafId = requestAnimationFrame(animate);

const pitchToggle = document.getElementById("pitchToggle");
const pitchPanel = document.getElementById("pitchPanel");
const pitchToggleIcon = document.getElementById("pitchToggleIcon");

if (pitchToggle && pitchPanel) {
  pitchToggle.addEventListener("click", () => {
    const isHidden = pitchPanel.classList.toggle("pitch-panel--collapsed");
    pitchToggleIcon.className = isHidden ? "bi bi-eye-slash" : "bi bi-eye";
    pitchToggle.setAttribute("aria-label", isHidden ? "Показать питч-слайдер" : "Скрыть питч-слайдер");
  });
}
