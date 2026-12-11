import React, { useEffect, useRef, useState } from 'react';
import { SilenceRegion, SyncSegment } from '../types/sync';
import { formatDisplayTime } from '../utils/exporters';

interface WaveformCanvasProps {
  peaks: number[];
  duration: number;
  currentTime: number;
  silenceRegions: SilenceRegion[];
  segments: SyncSegment[];
  activeSegmentId: string | null;
  zoom: number;
  onSeek: (time: number) => void;
}

export const WaveformCanvas: React.FC<WaveformCanvasProps> = ({
  peaks,
  duration,
  currentTime,
  silenceRegions,
  segments,
  activeSegmentId,
  zoom,
  onSeek,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hoverInfo, setHoverInfo] = useState<{ x: number; time: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [containerWidth, setContainerWidth] = useState(800);

  // Track container width for crisp canvas sizing
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          setContainerWidth(Math.floor(entry.contentRect.width));
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Keep playhead visible when zoomed in
  useEffect(() => {
    const el = containerRef.current;
    if (!el || zoom <= 1 || duration <= 0) return;
    const totalWidth = containerWidth * zoom;
    const playheadX = (currentTime / duration) * totalWidth;
    const viewLeft = el.scrollLeft;
    const viewRight = viewLeft + el.clientWidth;
    if (playheadX < viewLeft + 40 || playheadX > viewRight - 40) {
      el.scrollLeft = Math.max(0, playheadX - el.clientWidth * 0.35);
    }
  }, [currentTime, duration, zoom, containerWidth]);

  const canvasWidth = Math.max(containerWidth, Math.floor(containerWidth * zoom));
  const canvasHeight = 148;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvasWidth * dpr;
    canvas.height = canvasHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    if (duration <= 0 || peaks.length === 0) return;

    const timeToX = (t: number) => (t / duration) * canvasWidth;

    // 1. Shade detected silence regions
    ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
    for (const gap of silenceRegions) {
      const x1 = timeToX(gap.start);
      const x2 = timeToX(gap.end);
      if (x2 - x1 >= 1) {
        ctx.fillRect(x1, 22, x2 - x1, canvasHeight - 22);
      }
    }

    // 2. Highlight active segment band
    const activeSeg = segments.find((s) => s.id === activeSegmentId);
    if (activeSeg) {
      const sx = timeToX(activeSeg.start);
      const sw = Math.max(2, timeToX(activeSeg.end) - sx);
      ctx.fillStyle = 'rgba(37, 99, 235, 0.09)';
      ctx.fillRect(sx, 22, sw, canvasHeight - 22);
    }

    // 3. Draw top ruler hairline
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 22);
    ctx.lineTo(canvasWidth, 22);
    ctx.stroke();

    // 4. Draw waveform bars
    const centerY = 22 + (canvasHeight - 26) / 2;
    const maxBarHeight = (canvasHeight - 38) / 2;
    const barCount = peaks.length;
    const playProgress = currentTime / duration;

    // Draw crisp bars sampled across canvasWidth
    const stepPx = Math.max(2, Math.floor(canvasWidth / 450));
    const barW = Math.max(1.5, stepPx - 1);

    for (let x = 0; x < canvasWidth; x += stepPx) {
      const norm = x / canvasWidth;
      const peakIdx = Math.min(barCount - 1, Math.floor(norm * barCount));
      const amp = peaks[peakIdx];
      const h = Math.max(2, amp * maxBarHeight);
      const isPlayed = norm <= playProgress;

      ctx.fillStyle = isPlayed ? '#2563EB' : '#CBD5E1';
      ctx.fillRect(x, centerY - h, barW, h * 2);
    }

    // 5. Draw segment boundaries and index ticks
    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.textBaseline = 'middle';
    let lastLabelX = -30;

    for (const seg of segments) {
      const sx = timeToX(seg.start);
      const isActive = seg.id === activeSegmentId;

      ctx.strokeStyle = isActive ? '#2563EB' : 'rgba(15, 23, 42, 0.22)';
      ctx.lineWidth = isActive ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(sx, 22);
      ctx.lineTo(sx, canvasHeight);
      ctx.stroke();

      if (sx - lastLabelX >= 22) {
        ctx.fillStyle = isActive ? '#2563EB' : '#64748B';
        ctx.fillText(String(seg.index), sx + 3, 11);
        lastLabelX = sx;
      }
    }

    // 6. Draw playhead line
    const playX = timeToX(currentTime);
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(playX, 0);
    ctx.lineTo(playX, canvasHeight);
    ctx.stroke();

    // Playhead cap triangle
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.moveTo(playX - 4, 0);
    ctx.lineTo(playX + 4, 0);
    ctx.lineTo(playX, 6);
    ctx.closePath();
    ctx.fill();
  }, [peaks, duration, currentTime, silenceRegions, segments, activeSegmentId, canvasWidth, canvasHeight]);

  const computeTimeFromPointer = (clientX: number): number => {
    const canvas = canvasRef.current;
    if (!canvas || duration <= 0) return 0;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * duration;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (duration <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    onSeek(computeTimeFromPointer(e.clientX));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || duration <= 0) return;
    const rect = canvas.getBoundingClientRect();
    const time = computeTimeFromPointer(e.clientX);
    setHoverInfo({ x: e.clientX - rect.left, time });
    if (isDragging) {
      onSeek(time);
    }
  };

  const handlePointerUp = () => {
    setIsDragging(false);
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full overflow-x-auto border border-slate-200 rounded-lg bg-white"
    >
      <div className="relative" style={{ width: canvasWidth, height: canvasHeight }}>
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            setHoverInfo(null);
            setIsDragging(false);
          }}
          style={{ width: canvasWidth, height: canvasHeight }}
          className="block cursor-crosshair touch-none"
          aria-label="Forma d'onda audio interattiva"
        />

        {hoverInfo && duration > 0 && (
          <div
            className="pointer-events-none absolute top-1 px-1.5 py-0.5 rounded bg-slate-900 text-white text-[11px] font-mono tabular-nums shadow-sm -translate-x-1/2"
            style={{ left: Math.max(26, Math.min(canvasWidth - 26, hoverInfo.x)) }}
          >
            {formatDisplayTime(hoverInfo.time)}
          </div>
        )}
      </div>
    </div>
  );
};
