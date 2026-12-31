import React, { useEffect, useRef } from 'react';
import type { EnvironmentId } from '../types/torotot';

interface WaveformScopeProps {
  getWaveformData: (target: Float32Array) => boolean;
  accentHex: string;
  environment: EnvironmentId;
}

export const WaveformScope: React.FC<WaveformScopeProps> = ({
  getWaveformData,
  accentHex,
  environment,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const getterRef = useRef(getWaveformData);
  const accentRef = useRef(accentHex);
  const darkRef = useRef(environment === 'festive');

  useEffect(() => {
    getterRef.current = getWaveformData;
  }, [getWaveformData]);

  useEffect(() => {
    accentRef.current = accentHex;
  }, [accentHex]);

  useEffect(() => {
    darkRef.current = environment === 'festive';
  }, [environment]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const samples = new Float32Array(256);
    let rafId = 0;
    let active = true;

    const render = () => {
      if (!active) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = Math.max(120, canvas.clientWidth);
      const cssH = Math.max(24, canvas.clientHeight);
      if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cssW, cssH);

      const isDark = darkRef.current;
      const midY = cssH / 2;

      // Subtle baseline
      ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.1)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(cssW, midY);
      ctx.stroke();

      const hasData = getterRef.current(samples);
      ctx.strokeStyle = accentRef.current;
      ctx.lineWidth = 1.75;
      ctx.lineJoin = 'round';
      ctx.beginPath();

      for (let i = 0; i < samples.length; i++) {
        const x = (i / (samples.length - 1)) * cssW;
        const val = hasData ? samples[i] : 0;
        const y = midY - Math.max(-0.92, Math.min(0.92, val * 1.35)) * (cssH * 0.44);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      active = false;
      cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-label="Live horn audio waveform"
      className={`h-8 w-full rounded-lg border ${
        environment === 'festive'
          ? 'border-white/10 bg-black/25'
          : 'border-slate-200/80 bg-slate-50'
      }`}
    />
  );
};
