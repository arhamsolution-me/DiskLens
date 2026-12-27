import React from 'react';

export interface ScanSkeletonProps {
  statusLabel?: string;
}

export const ScanSkeleton: React.FC<ScanSkeletonProps> = ({ statusLabel = 'Scanning filesystem metadata...' }) => {
  return (
    <div
      role="status"
      aria-label={statusLabel}
      className="space-y-4 rounded-xl border border-[#334155] bg-[#1E293B] p-5 light-orange:border-[#E2E8F0] light-orange:bg-white"
    >
      <div className="flex items-center justify-between">
        <div className="h-4 w-48 animate-pulse rounded bg-[#334155] motion-reduce:animate-none light-orange:bg-[#E2E8F0]" />
        <span className="text-xs font-medium text-[#94A3B8] light-orange:text-[#52525B]">
          {statusLabel}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="h-16 animate-pulse rounded-lg bg-[#0F172A]/70 motion-reduce:animate-none light-orange:bg-[#F8FAFC]"
          />
        ))}
      </div>

      <div className="space-y-2.5 pt-2">
        {[0, 1, 2, 3].map((row) => (
          <div
            key={row}
            className="flex items-center justify-between gap-4 rounded-lg border border-[#334155]/60 px-4 py-3 light-orange:border-[#E2E8F0]"
          >
            <div className="h-3.5 w-1/3 animate-pulse rounded bg-[#334155] motion-reduce:animate-none light-orange:bg-[#E2E8F0]" />
            <div className="h-3.5 w-1/5 animate-pulse rounded bg-[#334155] motion-reduce:animate-none light-orange:bg-[#E2E8F0]" />
            <div className="h-3.5 w-24 animate-pulse rounded bg-[#334155] motion-reduce:animate-none light-orange:bg-[#E2E8F0]" />
          </div>
        ))}
      </div>
    </div>
  );
};
