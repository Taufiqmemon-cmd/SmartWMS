import { Suspense } from "react";
import { PageLoadingSkeleton } from "@/components/loading-system";
import { LocationsPageClient } from "./locations-client";

type LocationsPageProps = {
  searchParams: Promise<{ create?: string | string[] }>;
};

async function LocationsPageContent({ searchParams }: LocationsPageProps) {
  const params = await searchParams;
  return <LocationsPageClient createRequested={params.create === "1"} />;
}

export default function LocationsPage({ searchParams }: LocationsPageProps) {
  return (
    <Suspense fallback={<PageLoadingSkeleton />}>
      <LocationsPageContent searchParams={searchParams} />
    </Suspense>
  );
}
