"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuthSession } from "@/components/auth-boundary";
import { PageLoadingSkeleton } from "@/components/loading-system";
import { startRouteProgress } from "@/components/route-progress";
import LandingPage from "./landing-page";

export default function RootRoute() {
  const { user } = useAuthSession();
  const router = useRouter();

  useEffect(() => {
    if (!user) return;
    startRouteProgress();
    router.replace("/dashboard");
  }, [router, user]);

  return user ? <PageLoadingSkeleton /> : <LandingPage />;
}
