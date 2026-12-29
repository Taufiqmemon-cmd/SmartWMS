import Link from "next/link";
import { ArrowDownToLine, MapPin, Plus, ScanLine } from "lucide-react";

type InventoryActionBarProps = {
  onAddStock: () => void;
  onUploadCsv: () => void;
  onScan: () => void;
  canMutate?: boolean;
  canAddLocation?: boolean;
};

const actionClassName =
  "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm font-semibold text-emerald-950 transition-colors hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 sm:flex-1";

export function InventoryActionBar({
  onAddStock,
  onUploadCsv,
  onScan,
  canMutate = true,
  canAddLocation = true,
}: InventoryActionBarProps) {
  return (
    <nav
      aria-label="Inventory quick actions"
      className="grid grid-cols-2 gap-3 rounded-xl border border-emerald-100 bg-emerald-50/60 p-3 sm:flex sm:flex-wrap"
    >
      {canMutate && (
        <>
          <button type="button" onClick={onAddStock} className={actionClassName}>
            <Plus size={17} aria-hidden="true" />
            Add Stock
          </button>
          <button type="button" onClick={onUploadCsv} className={actionClassName}>
            <ArrowDownToLine size={17} aria-hidden="true" />
            Upload CSV
          </button>
        </>
      )}
      <button type="button" onClick={onScan} className={actionClassName} aria-label="Scan a location QR code">
        <ScanLine size={17} aria-hidden="true" />
        Scan
      </button>
      {canAddLocation && (
        <Link href="/locations?create=1" className={actionClassName}>
          <MapPin size={17} aria-hidden="true" />
          Add Location
        </Link>
      )}
    </nav>
  );
}
