"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { LoaderCircle } from "lucide-react";

const DEFAULT_LOADING_DELAY = 140;

export function LoadingButton({
  pending,
  pendingLabel = "Working…",
  delay = DEFAULT_LOADING_DELAY,
  disabled,
  children,
  className,
  "aria-label": ariaLabel,
  ...buttonProps
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  pending: boolean;
  pendingLabel?: string;
  delay?: number;
  children: ReactNode;
}) {
  return (
    <button
      {...buttonProps}
      disabled={disabled || pending}
      aria-busy={pending}
      aria-label={pending ? pendingLabel : ariaLabel}
      className={`loading-button ${className ?? ""}`}
    >
      <span
        className="loading-button__content"
        style={pending ? { animationDelay: `${delay}ms` } : undefined}
      >
        {children}
      </span>
      {pending && (
        <span
          aria-hidden="true"
          className="loading-button__pending"
          style={{ animationDelay: `${delay}ms` }}
        >
          <LoaderCircle aria-hidden="true" className="shrink-0 animate-spin" size={16} />
          <span>{pendingLabel}</span>
        </span>
      )}
    </button>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`loading-skeleton ${className}`} />;
}

export function TableSkeletonRows({
  columns,
  rows = 5,
  active = true,
  delay = DEFAULT_LOADING_DELAY,
}: {
  columns: number;
  rows?: number;
  active?: boolean;
  delay?: number;
}) {
  if (!active) return null;

  return (
    <>
      <tr className="sr-only">
        <td colSpan={columns}>
          <span role="status">Loading records</span>
        </td>
      </tr>
      {Array.from({ length: rows }, (_, row) => (
        <tr key={row} aria-hidden="true" className="loading-delayed" style={{ animationDelay: `${delay}ms` }}>
          {Array.from({ length: columns }, (_, column) => (
            <td key={column} className="px-4 py-3">
              <Skeleton className="h-4 w-full max-w-40 rounded" />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

export function MetricSkeletonGrid({
  count = 4,
  desktopColumns = 4,
  label = "Loading metrics",
  active = true,
  delay = DEFAULT_LOADING_DELAY,
}: {
  count?: number;
  desktopColumns?: 3 | 4 | 5;
  label?: string;
  active?: boolean;
  delay?: number;
}) {
  if (!active) return null;
  const columnsClass = desktopColumns === 3
    ? "sm:grid-cols-3"
    : desktopColumns === 5
      ? "sm:grid-cols-2 xl:grid-cols-5"
      : "sm:grid-cols-2 xl:grid-cols-4";

  return (
    <div role="status" aria-label={label} className={`loading-delayed grid gap-3 ${columnsClass}`} style={{ animationDelay: `${delay}ms` }}>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="rounded-xl border border-slate-200 bg-white p-4">
          <Skeleton className="h-4 w-24 rounded" />
          <Skeleton className="mt-3 h-7 w-32 rounded" />
        </div>
      ))}
    </div>
  );
}

export function PanelSkeleton({
  className = "h-64",
  active = true,
  delay = DEFAULT_LOADING_DELAY,
}: {
  className?: string;
  active?: boolean;
  delay?: number;
}) {
  if (!active) return null;

  return (
    <div role="status" aria-label="Loading content" className="loading-delayed rounded-xl border border-slate-200 bg-white p-4" style={{ animationDelay: `${delay}ms` }}>
      <Skeleton className="mb-5 h-5 w-40 rounded" />
      <Skeleton className={`w-full rounded-lg ${className}`} />
    </div>
  );
}

export function PageLoadingSkeleton() {
  return (
    <main role="status" aria-label="Loading page" className="min-h-screen space-y-5 bg-slate-50 p-4 sm:p-6 lg:p-8">
      <Skeleton className="h-9 w-56 rounded-lg" />
      <MetricSkeletonGrid delay={0} />
      <PanelSkeleton className="h-56" delay={0} />
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white p-4">
        <Skeleton className="mb-4 h-6 w-48 rounded" />
        <div className="space-y-3">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-9 w-full rounded" />
          ))}
        </div>
      </div>
    </main>
  );
}
