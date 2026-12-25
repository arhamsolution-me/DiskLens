import React from 'react';
import { JobStatus } from '../../lib/folder-tree';

export interface LiquidScanButtonProps {
  status: JobStatus | 'idle';
  progress: number;
  disabled?: boolean;
  onStart: () => void;
  onViewHistory?: () => void;
}

export const LiquidScanButton: React.FC<LiquidScanButtonProps> = ({
  status,
  progress,
  disabled = false,
  onStart,
  onViewHistory,
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(progress)));
  const isScanning = status === 'queued' || status === 'claimed' || status === 'running';
  const isComplete = status === 'completed';

  const label = isScanning
    ? `Scanning... ${clamped}%`
    : isComplete
      ? 'Scan complete · View history'
      : 'Start scan';

  const handleClick = () => {
    if (isComplete && onViewHistory) {
      onViewHistory();
      return;
    }
    if (!isScanning && !disabled) {
      onStart();
    }
  };

  // Wave vertical offset: 100% -> top (0), 0% -> bottom (44)
  const waveY = 44 - (clamped / 100) * 44;

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={disabled || isScanning}
      aria-live="polite"
      className="relative inline-flex h-11 min-w-[180px] items-center justify-center overflow-hidden rounded-full border border-[#F97316]/60 bg-[#1E293B] px-6 text-sm font-semibold text-white shadow-sm transition-transform active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F172A]"
    >
      {/* Animated SVG liquid wave fill */}
      <svg
        aria-hidden="true"
        viewBox="0 0 200 44"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        <defs>
          <linearGradient id="disklens-liquid-grad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#EA580C" />
            <stop offset="100%" stopColor="#F97316" />
          </linearGradient>
        </defs>
        <path
          fill="url(#disklens-liquid-grad)"
          d={
            isScanning
              ? `M0,${waveY} Q50,${waveY - 6} 100,${waveY} T200,${waveY} L200,44 L0,44 Z`
              : isComplete
                ? 'M0,0 L200,0 L200,44 L0,44 Z'
                : 'M0,0 L200,0 L200,44 L0,44 Z'
          }
          className="transition-all duration-300 ease-out motion-reduce:transition-none"
        />
      </svg>

      <span className="relative z-10 flex items-center gap-2 whitespace-nowrap">
        {isScanning && (
          <span
            aria-hidden="true"
            className="h-2 w-2 animate-pulse rounded-full bg-white motion-reduce:animate-none"
          />
        )}
        {label}
      </span>
    </button>
  );
};
