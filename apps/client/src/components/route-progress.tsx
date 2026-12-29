"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

export const ROUTE_NAVIGATION_START = "smartwms:route-navigation-start";
const ROUTE_PROGRESS_DELAY = 120;
const ROUTE_PROGRESS_TIMEOUT = 15_000;

export function startRouteProgress() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(ROUTE_NAVIGATION_START));
  }
}

export function RouteProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname ?? ""}?${searchParams.toString()}`;
  return <RouteProgressForRoute key={routeKey} />;
}

function RouteProgressForRoute() {
  const [navigating, setNavigating] = useState(false);

  const start = useCallback(() => {
    setNavigating(true);
  }, []);

  useEffect(() => {
    if (!navigating) return;
    const timeout = window.setTimeout(() => setNavigating(false), ROUTE_PROGRESS_TIMEOUT);
    return () => window.clearTimeout(timeout);
  }, [navigating]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute("download")) return;
      if (anchor.target && anchor.target !== "_self") return;

      const destination = new URL(anchor.href, window.location.href);
      const current = `${window.location.pathname}${window.location.search}`;
      if (destination.origin === window.location.origin && `${destination.pathname}${destination.search}` !== current) start();
    };

    window.addEventListener(ROUTE_NAVIGATION_START, start);
    window.addEventListener("popstate", start);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener(ROUTE_NAVIGATION_START, start);
      window.removeEventListener("popstate", start);
      document.removeEventListener("click", onClick, true);
    };
  }, [start]);

  if (!navigating) return null;

  return (
    <div className="route-progress loading-delayed" style={{ animationDelay: `${ROUTE_PROGRESS_DELAY}ms` }} role="progressbar" aria-label="Loading page" aria-valuetext="Loading">
      <span className="route-progress__bar" />
    </div>
  );
}
