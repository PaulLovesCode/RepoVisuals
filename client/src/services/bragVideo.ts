import type { AnalyzeResponse } from '../types';
import { buildBragAdStory, type BragAdStory } from '../utils/bragAdStory';

export interface BragVideo {
  blob: Blob;
  url: string;
  extension: 'webm' | 'mp4';
  durationSeconds: number;
  hasAudio: boolean;
}

const WIDTH = 1280;
const HEIGHT = 720;
const FPS = 30;
const DURATION = 15;

const INK = '#F7F6F3';
const MUTED = '#9CA3AF';
const ACCENTS = ['#F43F5E', '#10B981', '#F59E0B', '#6366F1', '#8B5CF6'];
const FONT = 'Inter, "Segoe UI", system-ui, -apple-system, sans-serif';

/** Canvas + MediaRecorder are required to render a video in the browser. */
export function bragVideoSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.MediaRecorder === 'function' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function'
  );
}

function chooseFormat(): { mimeType: string; extension: 'webm' | 'mp4' } | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const options = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4' as const },
    { mimeType: 'video/mp4', extension: 'mp4' as const },
    { mimeType: 'video/webm;codecs=vp9', extension: 'webm' as const },
    { mimeType: 'video/webm;codecs=vp8', extension: 'webm' as const },
    { mimeType: 'video/webm', extension: 'webm' as const },
  ];
  return options.find((option) => MediaRecorder.isTypeSupported(option.mimeType)) ?? null;
}

function ease(value: number): number {
  const clamped = Math.max(0, Math.min(1, value));
  return clamped * clamped * (3 - 2 * clamped);
}

function fadeWindow(time: number, start: number, end: number, fade = 0.45): number {
  if (time < start || time > end) return 0;
  return Math.min(ease((time - start) / fade), ease((end - time) / fade));
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = 2): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && current) {
      lines.push(current);
      if (lines.length === maxLines) {
        lines[maxLines - 1] = `${lines[maxLines - 1]!.replace(/\s\S*$/, '')}…`;
        return lines;
      }
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function brandMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  const unit = size / 3.4;
  ctx.fillStyle = 'rgba(247,246,243,0.28)';
  ctx.fillRect(x, y, unit, unit);
  ctx.fillRect(x + unit * 1.25, y, unit, unit);
  ctx.fillRect(x, y + unit * 1.25, unit, unit);
  ctx.fillStyle = INK;
  ctx.fillRect(x + unit * 1.25, y + unit * 1.25, unit, unit);
}

function background(ctx: CanvasRenderingContext2D, time: number): void {
  const gradient = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  gradient.addColorStop(0, '#0B1120');
  gradient.addColorStop(0.55, '#111827');
  gradient.addColorStop(1, '#0A0F1C');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  for (let x = 40; x < WIDTH; x += 40) {
    for (let y = 40; y < HEIGHT; y += 40) {
      ctx.fillRect(x, y, 1, 1);
    }
  }

  const drift = Math.sin(time * 0.35) * 60;
  for (const [index, color] of ACCENTS.entries()) {
    const glow = ctx.createRadialGradient(
      180 + index * 290 + drift,
      160 + (index % 2) * 380,
      0,
      180 + index * 290 + drift,
      160 + (index % 2) * 380,
      280,
    );
    glow.addColorStop(0, `${color}22`);
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  bg: string,
  border: string,
  fg: string,
  centered = false,
): void {
  ctx.save();
  ctx.font = `600 13px ${FONT}`;
  const padX = 16;
  const height = 30;
  const width = ctx.measureText(text).width + padX * 2;
  const left = centered ? x - width / 2 : x;

  ctx.fillStyle = bg;
  roundedRect(ctx, left, y, width, height, 15);
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = fg;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + padX, y + height / 2 + 0.5);
  ctx.restore();
}

function sceneAudienceHook(ctx: CanvasRenderingContext2D, story: BragAdStory, time: number): void {
  const alpha = fadeWindow(time, 0, 3.3, 0.45);
  if (alpha <= 0) return;
  const rise = (1 - ease((time - 0.05) / 0.65)) * 22;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textBaseline = 'alphabetic';

  brandMark(ctx, 92, 74, 26);
  ctx.font = `600 15px ${FONT}`;
  ctx.fillStyle = MUTED;
  ctx.fillText('PRODUCT SPOTLIGHT  ·  REPOVISION', 130, 94);

  drawPill(
    ctx,
    `MADE FOR ${story.audience.toUpperCase()}`,
    92,
    170 + rise,
    'rgba(99,102,241,0.16)',
    'rgba(99,102,241,0.5)',
    '#C7D2FE',
  );

  ctx.font = `700 70px ${FONT}`;
  ctx.fillStyle = INK;
  const title = story.repoName.length > 22 ? `${story.repoName.slice(0, 21)}…` : story.repoName;
  ctx.fillText(title, 90, 286 + rise);

  ctx.font = `400 28px ${FONT}`;
  ctx.fillStyle = '#E2E8F0';
  const pitchLines = wrap(ctx, story.pitch, WIDTH - 200, 3);
  pitchLines.forEach((line, index) => {
    ctx.fillText(line, 92, 354 + rise + index * 40);
  });

  const barWidth = 460 * ease((time - 0.2) / 1.0);
  ctx.fillStyle = ACCENTS[3]!;
  ctx.fillRect(92, 512 + rise, barWidth, 4);

  ctx.font = `500 17px ${FONT}`;
  ctx.fillStyle = MUTED;
  ctx.fillText(`${story.owner}/${story.repoName}  ·  ${story.branch}  ·  ${story.statsLine}`, 92, 558 + rise);
  ctx.restore();
}

function sceneProblem(ctx: CanvasRenderingContext2D, story: BragAdStory, time: number): void {
  const alpha = fadeWindow(time, 3.1, 6.3, 0.45);
  if (alpha <= 0) return;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';

  drawPill(
    ctx,
    'THE PROBLEM IT SOLVES',
    WIDTH / 2,
    102,
    'rgba(244,63,94,0.16)',
    'rgba(244,63,94,0.5)',
    '#FDA4AF',
    true,
  );

  ctx.font = `600 36px ${FONT}`;
  ctx.fillStyle = INK;
  const lines = wrap(ctx, story.problemHeadline, WIDTH - 220, 3);
  lines.forEach((line, index) => {
    ctx.fillText(line, WIDTH / 2, 194 + index * 48);
  });

  const cardWidth = 340;
  const gap = 28;
  const startX = (WIDTH - (story.problemPoints.length * cardWidth + (story.problemPoints.length - 1) * gap)) / 2;

  story.problemPoints.forEach((point, index) => {
    const appear = ease((time - 3.35 - index * 0.18) / 0.45);
    if (appear <= 0) return;
    const x = startX + index * (cardWidth + gap);
    const y = 376 + (1 - appear) * 18;

    ctx.globalAlpha = alpha * appear;
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    roundedRect(ctx, x, y, cardWidth, 134, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(244,63,94,0.38)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.fillStyle = ACCENTS[0]!;
    ctx.beginPath();
    ctx.arc(x + 28, y + 36, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.font = `600 19px ${FONT}`;
    ctx.fillStyle = INK;
    const pLines = wrap(ctx, point, cardWidth - 52, 2);
    pLines.forEach((line, li) => ctx.fillText(line, x + 24, y + 76 + li * 26));
    ctx.textAlign = 'center';
  });

  ctx.globalAlpha = alpha * ease((time - 4.1) / 0.5);
  drawPill(
    ctx,
    `Solved cleanly with ${story.repoName}`,
    WIDTH / 2,
    562,
    'rgba(16,185,129,0.16)',
    'rgba(16,185,129,0.5)',
    '#6EE7B7',
    true,
  );
  ctx.restore();
}

function sceneHowItWorks(ctx: CanvasRenderingContext2D, story: BragAdStory, time: number): void {
  const alpha = fadeWindow(time, 6.1, 10.6, 0.45);
  if (alpha <= 0 || story.flowSteps.length === 0) return;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';

  drawPill(
    ctx,
    `HOW ${story.repoName.toUpperCase()} WORKS`,
    WIDTH / 2,
    84,
    'rgba(16,185,129,0.16)',
    'rgba(16,185,129,0.45)',
    '#6EE7B7',
    true,
  );

  ctx.font = `600 28px ${FONT}`;
  ctx.fillStyle = INK;
  const sub = wrap(ctx, story.solutionTagline, WIDTH - 280, 2);
  sub.forEach((line, idx) => ctx.fillText(line, WIDTH / 2, 154 + idx * 36));

  const count = story.flowSteps.length;
  const cardWidth = 342;
  const gap = 42;
  const startX = (WIDTH - (count * cardWidth + (count - 1) * gap)) / 2;
  const cardY = 258;
  const cardHeight = 290;

  // Determine which step has the spotlight (6.4 -> 10.2)
  const activeStep = Math.min(count - 1, Math.max(0, Math.floor(((time - 6.4) / 3.8) * count)));

  for (let i = 0; i < count - 1; i += 1) {
    const x1 = startX + i * (cardWidth + gap) + cardWidth;
    const x2 = x1 + gap;
    const y = cardY + cardHeight / 2;
    const lineProgress = ease((time - 6.5 - i * 0.3) / 0.45);
    if (lineProgress <= 0) continue;

    ctx.globalAlpha = alpha * lineProgress;
    ctx.strokeStyle = 'rgba(148,163,184,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.lineTo(x2, y);
    ctx.stroke();

    const pulse = (time * 0.9 + i * 0.35) % 1;
    ctx.fillStyle = ACCENTS[(i + 1) % ACCENTS.length]!;
    ctx.beginPath();
    ctx.arc(x1 + (x2 - x1) * pulse, y, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  story.flowSteps.forEach((step, index) => {
    const appear = ease((time - 6.25 - index * 0.22) / 0.45);
    if (appear <= 0) return;
    const x = startX + index * (cardWidth + gap);
    const isSpotlight = index === activeStep;
    const y = cardY + (1 - appear) * 18 - (isSpotlight ? 6 : 0);
    const accent = ACCENTS[(index + 1) % ACCENTS.length]!;

    ctx.globalAlpha = alpha * appear;
    ctx.shadowColor = isSpotlight ? `${accent}44` : 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = isSpotlight ? 26 : 16;
    ctx.fillStyle = isSpotlight ? '#1E293B' : '#161F30';
    roundedRect(ctx, x, y, cardWidth, cardHeight, 16);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.strokeStyle = isSpotlight ? accent : `${accent}55`;
    ctx.lineWidth = isSpotlight ? 2 : 1.25;
    ctx.stroke();

    // Step badge
    ctx.textAlign = 'left';
    ctx.font = `700 12px ${FONT}`;
    ctx.fillStyle = accent;
    ctx.fillText(`STEP ${index + 1}`, x + 24, y + 36);

    if (step.fileName) {
      ctx.textAlign = 'right';
      ctx.font = `500 12px ${FONT}`;
      ctx.fillStyle = MUTED;
      ctx.fillText(`[${step.fileName}]`, x + cardWidth - 22, y + 36);
    }

    ctx.textAlign = 'left';
    ctx.font = `700 22px ${FONT}`;
    ctx.fillStyle = INK;
    const titleLines = wrap(ctx, step.title, cardWidth - 48, 2);
    titleLines.forEach((line, li) => ctx.fillText(line, x + 24, y + 78 + li * 28));

    ctx.font = `400 16px ${FONT}`;
    ctx.fillStyle = '#CBD5E1';
    const detailLines = wrap(ctx, step.detail, cardWidth - 48, 4);
    detailLines.forEach((line, li) => ctx.fillText(line, x + 24, y + 148 + li * 24));
  });

  ctx.restore();
}

function sceneValueAndProof(ctx: CanvasRenderingContext2D, story: BragAdStory, time: number): void {
  const alpha = fadeWindow(time, 10.4, 13.4, 0.45);
  if (alpha <= 0) return;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';

  drawPill(
    ctx,
    'WHAT YOU GET',
    WIDTH / 2,
    98,
    'rgba(245,158,11,0.16)',
    'rgba(245,158,11,0.45)',
    '#FCD34D',
    true,
  );

  ctx.font = `700 36px ${FONT}`;
  ctx.fillStyle = INK;
  ctx.fillText(`Built for real-world ${story.audience.toLowerCase()}`, WIDTH / 2, 178);

  const count = story.valueCards.length;
  const cardWidth = 344;
  const gap = 26;
  const startX = (WIDTH - (count * cardWidth + (count - 1) * gap)) / 2;

  story.valueCards.forEach((card, index) => {
    const appear = ease((time - 10.6 - index * 0.16) / 0.45);
    if (appear <= 0) return;
    const x = startX + index * (cardWidth + gap);
    const y = 248 + (1 - appear) * 18;
    const color = ACCENTS[(index + 2) % ACCENTS.length]!;

    ctx.globalAlpha = alpha * appear;
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    roundedRect(ctx, x, y, cardWidth, 250, 18);
    ctx.fill();
    ctx.strokeStyle = `${color}66`;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.font = `700 12px ${FONT}`;
    ctx.fillStyle = color;
    ctx.fillText(card.tag.slice(0, 26).toUpperCase(), x + 26, y + 40);

    ctx.font = `700 24px ${FONT}`;
    ctx.fillStyle = INK;
    const tLines = wrap(ctx, card.title, cardWidth - 52, 2);
    tLines.forEach((line, li) => ctx.fillText(line, x + 26, y + 82 + li * 30));

    ctx.font = `400 16px ${FONT}`;
    ctx.fillStyle = '#CBD5E1';
    const sLines = wrap(ctx, card.summary, cardWidth - 52, 3);
    sLines.forEach((line, li) => ctx.fillText(line, x + 26, y + 154 + li * 24));
  });

  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';
  ctx.font = `500 16px ${FONT}`;
  ctx.fillStyle = MUTED;
  ctx.fillText(`Grounded in real code: ${story.statsLine}`, WIDTH / 2, 566);
  ctx.restore();
}

function sceneOutro(ctx: CanvasRenderingContext2D, story: BragAdStory, time: number): void {
  // Fade in only: the last captured frame must still show the closing CTA card.
  const alpha = ease((time - 13.2) / 0.45);
  if (alpha <= 0) return;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';

  ctx.font = `700 54px ${FONT}`;
  ctx.fillStyle = INK;
  ctx.fillText(`Ship faster with ${story.repoName}.`, WIDTH / 2, 316);

  ctx.font = `400 24px ${FONT}`;
  ctx.fillStyle = '#CBD5E1';
  ctx.fillText(`Built for ${story.audience}`, WIDTH / 2, 374);

  ctx.font = `500 18px ${FONT}`;
  ctx.fillStyle = ACCENTS[3]!;
  ctx.fillText(`github.com/${story.owner}/${story.repoName}   ·   REPOVISION`, WIDTH / 2, 444);
  ctx.restore();
}

function drawFrame(ctx: CanvasRenderingContext2D, story: BragAdStory, time: number): void {
  background(ctx, time);
  sceneAudienceHook(ctx, story, time);
  sceneProblem(ctx, story, time);
  sceneHowItWorks(ctx, story, time);
  sceneValueAndProof(ctx, story, time);
  sceneOutro(ctx, story, time);
}

const SCENE_CHIME_TIMES = [0.05, 3.15, 6.15, 10.45, 13.25] as const;
const SCENE_CHIME_FREQS = [523.25, 659.25, 783.99, 880.0, 1046.5] as const;

const CHORD_PROGRESSION: ReadonlyArray<readonly number[]> = [
  [174.61, 261.63, 329.63, 392.0], // Fmaj9
  [196.0, 293.66, 329.63, 440.0],  // G6
  [164.81, 246.94, 293.66, 392.0], // Em7
  [220.0, 261.63, 329.63, 493.88], // Am9
];

/**
 * Builds a 15-second ambient Web Audio soundtrack (warm lowpass pad + scene transition chimes)
 * routed to a MediaStreamDestination. Returns null if Web Audio is unavailable or blocked.
 */
export function createBragSoundtrack(
  durationSeconds: number,
): { stream: MediaStream; cleanup: () => void } | null {
  if (typeof window === 'undefined' || typeof window.AudioContext !== 'function') {
    return null;
  }

  let audioCtx: AudioContext | null = null;
  try {
    audioCtx = new window.AudioContext();
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }

    const dest = audioCtx.createMediaStreamDestination();
    const masterGain = audioCtx.createGain();
    const padFilter = audioCtx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 900;
    padFilter.Q.value = 0.7;

    padFilter.connect(masterGain);
    masterGain.connect(dest);

    const now = audioCtx.currentTime;
    const fadeOutStart = Math.max(now, now + durationSeconds - 0.6);
    const endTime = now + durationSeconds;

    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(0.9, now + 0.35);
    masterGain.gain.setValueAtTime(0.9, fadeOutStart);
    masterGain.gain.linearRampToValueAtTime(0.0001, endTime);

    const chordDuration = durationSeconds / CHORD_PROGRESSION.length;
    CHORD_PROGRESSION.forEach((freqs, chordIdx) => {
      if (!audioCtx) return;
      const chordStart = now + chordIdx * chordDuration;
      const chordEnd = Math.min(endTime, chordStart + chordDuration + 0.2);

      freqs.forEach((freq, voiceIdx) => {
        if (!audioCtx) return;
        const osc = audioCtx.createOscillator();
        const voiceGain = audioCtx.createGain();
        osc.type = voiceIdx % 2 === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, chordStart);

        voiceGain.gain.setValueAtTime(0.0001, chordStart);
        voiceGain.gain.linearRampToValueAtTime(0.055, chordStart + 0.6);
        voiceGain.gain.setValueAtTime(0.055, Math.max(chordStart + 0.6, chordEnd - 0.45));
        voiceGain.gain.linearRampToValueAtTime(0.0001, chordEnd);

        osc.connect(voiceGain);
        voiceGain.connect(padFilter);
        osc.start(chordStart);
        osc.stop(chordEnd + 0.05);
      });
    });

    SCENE_CHIME_TIMES.forEach((offset, idx) => {
      if (!audioCtx || offset >= durationSeconds) return;
      const chimeStart = now + offset;
      const chimeEnd = Math.min(endTime, chimeStart + 0.7);
      const osc = audioCtx.createOscillator();
      const chimeGain = audioCtx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(SCENE_CHIME_FREQS[idx] ?? 659.25, chimeStart);

      chimeGain.gain.setValueAtTime(0.0001, chimeStart);
      chimeGain.gain.linearRampToValueAtTime(0.11, chimeStart + 0.015);
      chimeGain.gain.exponentialRampToValueAtTime(0.0001, chimeEnd);

      osc.connect(chimeGain);
      chimeGain.connect(masterGain);
      osc.start(chimeStart);
      osc.stop(chimeEnd + 0.05);
    });

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      dest.stream.getTracks().forEach((track) => track.stop());
      if (audioCtx && audioCtx.state !== 'closed') {
        void audioCtx.close().catch(() => {});
      }
    };

    return { stream: dest.stream, cleanup };
  } catch {
    if (audioCtx && audioCtx.state !== 'closed') {
      void audioCtx.close().catch(() => {});
    }
    return null;
  }
}

/**
 * Generates a crisp ~15-second spoken commercial script covering Audience, Problem,
 * How It Works, and CTA for live SpeechSynthesis voiceover.
 */
export function buildVoiceoverScript(analysis: AnalyzeResponse): string {
  const story = buildBragAdStory(analysis);
  const cleanPitch = story.pitch.replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '');
  const problemSummary = story.problemPoints.slice(0, 2).join(' and ').toLowerCase();
  const stepsSummary = story.flowSteps
    .slice(0, 3)
    .map((step) => step.title.replace(/[.!?]+$/, ''))
    .join(', then ');

  return [
    `Built for ${story.audience}, ${story.repoName}. ${cleanPitch}.`,
    `Stop struggling with ${problemSummary}.`,
    stepsSummary ? `How it works: ${stepsSummary}.` : story.solutionTagline,
    `Ship faster with ${story.repoName}.`,
  ].join(' ');
}

/**
 * Records a short architecture reel from the current analysis. Runs in real time
 * (the browser can only capture frames as they are drawn), so callers should show
 * progress while this resolves.
 */
export function generateBragVideo(
  analysis: AnalyzeResponse,
  onProgress?: (progress: number) => void,
  signal?: AbortSignal,
): Promise<BragVideo> {
  const format = chooseFormat();
  if (!format) {
    return Promise.reject(new Error('This browser cannot record video. Try Chrome, Edge or Firefox.'));
  }

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('Could not create a video canvas.'));

  const canvasStream = canvas.captureStream(FPS);
  let soundtrack = createBragSoundtrack(DURATION);
  let stream: MediaStream = canvasStream;
  let hasAudio = false;
  let recorder: MediaRecorder;

  try {
    if (soundtrack && soundtrack.stream.getAudioTracks().length > 0) {
      const combined = new MediaStream([
        ...canvasStream.getVideoTracks(),
        ...soundtrack.stream.getAudioTracks(),
      ]);
      recorder = new MediaRecorder(combined, {
        mimeType: format.mimeType,
        videoBitsPerSecond: 4_000_000,
      });
      stream = combined;
      hasAudio = true;
    } else {
      soundtrack?.cleanup();
      soundtrack = null;
      recorder = new MediaRecorder(canvasStream, {
        mimeType: format.mimeType,
        videoBitsPerSecond: 4_000_000,
      });
    }
  } catch {
    soundtrack?.cleanup();
    soundtrack = null;
    stream = canvasStream;
    hasAudio = false;
    recorder = new MediaRecorder(canvasStream, {
      mimeType: format.mimeType,
      videoBitsPerSecond: 4_000_000,
    });
  }

  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };

  return new Promise<BragVideo>((resolve, reject) => {
    let frame = 0;
    let startedAt = 0;
    let settled = false;

    const cleanup = () => {
      cancelAnimationFrame(frame);
      stream.getTracks().forEach((track) => track.stop());
      canvasStream.getTracks().forEach((track) => track.stop());
      soundtrack?.cleanup();
      if (signal) signal.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (recorder.state !== 'inactive') recorder.stop();
      reject(new DOMException('Video generation cancelled.', 'AbortError'));
    };

    recorder.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('The browser failed to record the video.'));
    };

    recorder.onstop = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const blob = new Blob(chunks, { type: format.mimeType });
      if (blob.size === 0) {
        reject(new Error('The browser produced an empty video.'));
        return;
      }
      resolve({
        blob,
        url: URL.createObjectURL(blob),
        extension: format.extension,
        durationSeconds: DURATION,
        hasAudio,
      });
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort);
    }

    const story = buildBragAdStory(analysis);
    drawFrame(ctx, story, 0);
    recorder.start(250);
    startedAt = performance.now();

    const tick = (now: number) => {
      if (settled) return;
      const time = Math.min((now - startedAt) / 1000, DURATION);
      drawFrame(ctx, story, time);
      onProgress?.(time / DURATION);
      if (time >= DURATION) {
        if (recorder.state !== 'inactive') recorder.stop();
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  });
}
