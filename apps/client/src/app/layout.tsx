import type { Metadata } from "next";
import { Suspense } from "react";
import "./globals.css";
import { AuthBoundaryProvider } from "@/components/auth-boundary-provider";
import { PageLoadingSkeleton } from "@/components/loading-system";
import { RouteProgress } from "@/components/route-progress";

export const metadata: Metadata = {
  title: "SmartWMS | Warehouse Management",
  description: "SmartWMS warehouse and inventory management system",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className="h-full antialiased"
      suppressHydrationWarning
    >
      <body className="flex min-h-full flex-col">
        <Suspense fallback={null}>
          <RouteProgress />
        </Suspense>
        <Suspense fallback={<PageLoadingSkeleton />}>
          <AuthBoundaryProvider>{children}</AuthBoundaryProvider>
        </Suspense>
      </body>
    </html>
  );
}
