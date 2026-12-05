/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Celebration on a real milestone (a batch finishing): a short burst of
// particles from the button, and, when sound is on, a soft two-note chime.
import { reducedMotion } from "./motion.js";

/** @type {AudioContext | null} */
let audio = null;

/**
 * @param {HTMLCanvasElement} canvas the full-screen layer for particles
 * @param {{ x: number, y: number, colors: string[] }} origin screen position and palette
 */
export function burst(canvas, origin) {
  if (reducedMotion()) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = window.innerWidth;
  const height = window.innerHeight;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const particles = Array.from({ length: 70 }, (_, i) => {
    const angle = (Math.PI * 2 * i) / 70 + Math.random() * 0.3;
    const speed = 4 + Math.random() * 7;
    return {
      x: origin.x,
      y: origin.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 3,
      size: 3 + Math.random() * 4,
      color: origin.colors[i % origin.colors.length],
      spin: Math.random() * Math.PI,
    };
  });
  const started = performance.now();
  const duration = 1300;

  /** @param {number} now */
  const frame = (now) => {
    const t = (now - started) / duration;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (t >= 1) {
      canvas.width = 0;
      canvas.height = 0;
      return;
    }
    ctx.globalAlpha = Math.max(0, 1 - t * t);
    for (const p of particles) {
      p.vy += 0.32; // gravity
      p.vx *= 0.985;
      p.x += p.vx;
      p.y += p.vy;
      p.spin += 0.2;
      ctx.fillStyle = p.color;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.spin);
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/**
 * A soft chime: two sine notes with a slow fade. Needs a user gesture before
 * the first call (the batch button is one).
 */
export function chime() {
  try {
    audio ??= new AudioContext();
    const ctx = audio;
    if (ctx.state === "suspended") void ctx.resume();
    const now = ctx.currentTime;
    [[880, 0], [1318.5, 0.14]].forEach(([freq, delay]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.08, now + delay + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + 1.1);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + 1.2);
    });
  } catch {
    // No audio device or no AudioContext: the celebration is still shown.
  }
}
