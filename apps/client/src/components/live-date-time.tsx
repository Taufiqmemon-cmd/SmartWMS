'use client';

import { useEffect, useState } from 'react';
import { Clock3 } from 'lucide-react';

const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  weekday: 'long',
  day: '2-digit',
  month: 'long',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});
const timeFormatter = new Intl.DateTimeFormat('en-IN', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
  timeZone: 'Asia/Kolkata',
});
const sidebarDateFormatter = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: '2-digit',
  month: 'long',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

const subscribers = new Set<(now: Date) => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function publishClock() {
  const now = new Date();
  subscribers.forEach((subscriber) => subscriber(now));
}

function subscribe(subscriber: (now: Date) => void) {
  subscribers.add(subscriber);
  if (!timer) timer = setInterval(publishClock, 1000);
  subscriber(new Date());

  return () => {
    subscribers.delete(subscriber);
    if (!subscribers.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

export function LiveDateTime({ compact = false, sidebar = false }: { compact?: boolean; sidebar?: boolean }) {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => subscribe(setNow), []);

  if (!now) {
    if (sidebar) {
      return (
        <div aria-label="Loading current time" className="rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2.5 text-emerald-100/70 shadow-inner">
          <span className="block h-[14px] text-[9px] leading-[14px]">Loading current date…</span>
          <span className="mt-1 block h-4 text-xs leading-4">Loading current time…</span>
        </div>
      );
    }
    return <time className={compact ? 'text-[10px] leading-tight text-slate-500' : 'text-sm text-slate-500'}>Loading current time…</time>;
  }

  const date = dateFormatter.format(now);
  const time = `${timeFormatter.format(now).toUpperCase()} IST`;

  if (sidebar) {
    const dateParts = sidebarDateFormatter.formatToParts(now);
    const datePart = (type: Intl.DateTimeFormatPartTypes) => dateParts.find((part) => part.type === type)?.value ?? '';
    const sidebarDate = `${datePart('weekday')}, ${datePart('day')} ${datePart('month')} ${datePart('year')}`.toUpperCase();

    return (
      <time
        dateTime={now.toISOString()}
        aria-label={`Asia/Kolkata (IST), ${date}, ${time}`}
        className="block min-w-0 rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2.5 text-emerald-50 shadow-inner"
      >
        <span className="block whitespace-nowrap text-[9px] font-semibold leading-[14px] tracking-[0.08em] text-emerald-100/80">{sidebarDate}</span>
        <span className="mt-1 flex items-center justify-between gap-2 text-xs leading-4">
          <span className="flex min-w-0 items-center gap-1.5 font-semibold tabular-nums">
            <Clock3 size={13} aria-hidden="true" className="shrink-0 text-amber-200" />
            <span className="whitespace-nowrap">{time.replace(' IST', '')}</span>
          </span>
          <span className="shrink-0 text-[10px] font-medium tracking-wide text-amber-100">IST</span>
        </span>
      </time>
    );
  }

  return (
    <time
      dateTime={now.toISOString()}
      aria-label={`Asia/Kolkata (IST), ${date}, ${time}`}
      className={compact ? 'flex flex-col text-right text-[10px] leading-tight text-slate-500' : 'flex flex-col text-sm leading-5 text-slate-500'}
    >
      <span>{date}</span>
      <span className={compact ? 'font-semibold text-slate-700' : 'font-semibold text-slate-700'}>{time}</span>
    </time>
  );
}
