import { useEffect, useRef } from "react";
import type { AgentVoiceState } from "../../lib/agentVoice";

interface AgentEnergyFieldProps {
  state: AgentVoiceState;
  audioReactive: boolean;
  microphoneLevelRef: { current: number };
  reduceMotion: boolean;
}

interface FieldState {
  intensity: number;
  speed: number;
  gather: number;
}

const fieldStates: Record<AgentVoiceState, FieldState> = {
  idle: { intensity: 0.18, speed: 0.14, gather: 0.2 },
  requesting_permission: { intensity: 0.12, speed: 0.12, gather: 0.2 },
  wake_listening: { intensity: 0.4, speed: 0.28, gather: 0.25 },
  activated: { intensity: 0.52, speed: 0.34, gather: 0.3 },
  listening: { intensity: 0.42, speed: 0.3, gather: 0.25 },
  processing: { intensity: 0.64, speed: 0.5, gather: 0.75 },
  awaiting_clarification: { intensity: 0.46, speed: 0.3, gather: 0.55 },
  executing: { intensity: 0.78, speed: 0.72, gather: 0.35 },
  speaking: { intensity: 0.58, speed: 0.46, gather: 0.35 },
  interrupted: { intensity: 0.2, speed: 0.12, gather: 0.2 },
  error: { intensity: 0.08, speed: 0, gather: 0.2 },
};

function toRgba(color: string, alpha: number): string {
  const hex = color.trim().match(/^#([0-9a-f]{6})$/i)?.[1];
  if (!hex) return `rgba(79, 70, 229, ${alpha})`;
  const red = parseInt(hex.slice(0, 2), 16);
  const green = parseInt(hex.slice(2, 4), 16);
  const blue = parseInt(hex.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

function drawEnergyField(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  time: number,
  state: AgentVoiceState,
  microphoneLevel: number,
  accent: string,
) {
  const config = fieldStates[state];
  const centerX = width / 2;
  const centerY = height / 2;
  const audioBoost =
    state === "listening" || state === "wake_listening" || state === "activated"
      ? microphoneLevel
      : 0;
  const intensity = Math.min(1, config.intensity + audioBoost * 0.7);
  const phase = time * config.speed * 0.001;

  context.clearRect(0, 0, width, height);
  context.globalCompositeOperation = "source-over";

  const centerGlow = context.createRadialGradient(
    centerX,
    centerY,
    0,
    centerX,
    centerY,
    Math.min(width, height) * 0.43,
  );
  centerGlow.addColorStop(0, toRgba(accent, 0.11 + intensity * 0.12));
  centerGlow.addColorStop(0.52, toRgba(accent, 0.035 + intensity * 0.04));
  centerGlow.addColorStop(1, toRgba(accent, 0));
  context.fillStyle = centerGlow;
  context.fillRect(0, 0, width, height);

  const strandCount = 11;
  const amplitude = height * (0.012 + intensity * 0.055);
  const gatherStrength = config.gather;
  const speed = state === "executing" ? 1.65 : state === "processing" ? 1.2 : 1;
  const strandY = (strand: number, x: number) => {
    const distanceFromCenter = Math.abs(x - centerX) / Math.max(centerX, 1);
    const gatheredAmplitude = amplitude * (1 - distanceFromCenter * gatherStrength * 0.55);
    const base = (strand - (strandCount - 1) / 2) * height * 0.012;
    return (
      centerY +
      base +
      Math.sin(x * 0.019 + phase * speed + strand * 1.73) * gatheredAmplitude +
      Math.sin(x * 0.037 - phase * 1.27 + strand * 0.81) * gatheredAmplitude * 0.31 +
      Math.sin(x * 0.008 + phase * 0.7 + strand) * gatheredAmplitude * 0.22
    );
  };

  for (let strand = 0; strand < strandCount; strand += 1) {
    const opacity = state === "error" ? 0.12 : 0.2 + (strand % 4) * 0.055 + intensity * 0.25;
    context.beginPath();
    context.moveTo(-12, strandY(strand, -12));
    for (let x = 0; x <= width + 12; x += 12) {
      const currentY = strandY(strand, x);
      const nextY = strandY(strand, Math.min(width + 12, x + 12));
      context.quadraticCurveTo(x + 6, currentY, x + 12, (currentY + nextY) / 2);
    }
    context.strokeStyle = toRgba(accent, opacity);
    context.lineWidth = strand % 4 === 0 ? 1.35 : 0.8;
    context.shadowColor = accent;
    context.shadowBlur = state === "error" ? 0 : 4 + intensity * 9;
    context.stroke();

    if (strand % 2 === 0 && state !== "error") {
      const branchX = width * (0.22 + ((strand * 29) % 54) / 100);
      const branchY = strandY(strand, branchX);
      const direction = strand % 4 === 0 ? -1 : 1;
      const reach = height * (0.035 + intensity * 0.04);
      context.beginPath();
      context.moveTo(branchX, branchY);
      context.bezierCurveTo(
        branchX + width * 0.025,
        branchY + direction * reach * 0.15,
        branchX + width * 0.035,
        branchY + direction * reach * 0.8,
        branchX + width * 0.075,
        branchY + direction * reach,
      );
      context.strokeStyle = toRgba(accent, 0.16 + intensity * 0.18);
      context.lineWidth = 0.7;
      context.shadowBlur = 3 + intensity * 5;
      context.stroke();
    }
  }

  if (state !== "error") {
    context.globalCompositeOperation = "lighter";
    context.shadowBlur = 7;
    context.shadowColor = accent;
    for (let particle = 0; particle < 13; particle += 1) {
      const strand = (particle * 3) % strandCount;
      const travel =
        (time * (0.012 + fieldStates[state].speed * 0.022) + particle * 71) % (width + 36);
      const x = travel - 18;
      const radius = particle % 4 === 0 ? 1.65 : 1.1;
      context.beginPath();
      context.arc(x, strandY(strand, x), radius, 0, Math.PI * 2);
      context.fillStyle = toRgba(accent, 0.3 + intensity * 0.28);
      context.fill();
    }
  }

  context.globalCompositeOperation = "source-over";
  context.shadowBlur = 0;
}

export function AgentEnergyField({
  state,
  audioReactive,
  microphoneLevelRef,
  reduceMotion,
}: AgentEnergyFieldProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let motionReduced = reduceMotion || motionQuery.matches;
    let frameId = 0;
    let lastDraw = 0;
    let width = 0;
    let height = 0;
    let accent = getComputedStyle(canvas).getPropertyValue("--accent").trim() || "#4f46e5";

    const draw = (timestamp: number) => {
      if (!width || !height) return;
      drawEnergyField(
        context,
        width,
        height,
        motionReduced ? 0 : timestamp,
        state,
        audioReactive ? microphoneLevelRef.current : 0,
        accent,
      );
    };

    const animate = (timestamp: number) => {
      if (timestamp - lastDraw >= 1000 / 30) {
        draw(timestamp);
        lastDraw = timestamp;
      }
      if (!motionReduced && state !== "error") {
        frameId = window.requestAnimationFrame(animate);
      }
    };

    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      width = bounds.width;
      height = bounds.height;
      canvas.width = Math.max(1, Math.round(width * pixelRatio));
      canvas.height = Math.max(1, Math.round(height * pixelRatio));
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      draw(performance.now());
    };

    const startAnimation = () => {
      if (frameId) window.cancelAnimationFrame(frameId);
      frameId = 0;
      if (motionReduced || state === "error") {
        draw(0);
      } else {
        frameId = window.requestAnimationFrame(animate);
      }
    };

    const updateMotionPreference = () => {
      motionReduced = reduceMotion || motionQuery.matches;
      startAnimation();
    };
    const updateThemeAccent = () => {
      accent = getComputedStyle(canvas).getPropertyValue("--accent").trim() || "#4f46e5";
      if (motionReduced || state === "error") draw(0);
    };
    const resizeObserver = new ResizeObserver(resize);
    const themeObserver = new MutationObserver(updateThemeAccent);

    resizeObserver.observe(canvas);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    motionQuery.addEventListener("change", updateMotionPreference);
    resize();
    startAnimation();

    return () => {
      if (frameId) window.cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      themeObserver.disconnect();
      motionQuery.removeEventListener("change", updateMotionPreference);
    };
  }, [audioReactive, microphoneLevelRef, reduceMotion, state]);

  return (
    <canvas ref={canvasRef} className="agent-energy-field" aria-hidden="true" role="presentation" />
  );
}
