"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import { X } from "lucide-react";
import { LoadingButton } from "@/components/loading-system";
import { apiFetch } from "@/lib/api";
import { getApiBaseUrl } from "@/lib/env.validation";

const API = getApiBaseUrl();

type ReservationLocation = {
  id: string;
  code: string;
  warehouseName: string;
  availableQuantity: string;
};

type ReservationRecord = {
  id: string;
  locationCode: string;
  warehouseName: string;
  quantity: string;
  remainingQuantity: string;
  fulfilledQuantity: string;
  releasedAt: string | null;
  status: string;
};

type ReservationLine = {
  id: string;
  product: { name: string; sku: string };
  orderedQuantity: string;
  shippedQuantity: string;
  alreadyReservedQuantity: string;
  remainingReservedQuantity: string;
  unreservedQuantity: string;
  eligibleLocations: ReservationLocation[];
  reservations: ReservationRecord[];
};

type ReservationOrder = {
  id: string;
  orderNumber: string;
  status: string;
  warehouse: { name: string };
  items: ReservationLine[];
};

type Props = {
  orderId: string;
  orderNumber: string;
  onClose: () => void;
};

export function ReservationManager({ orderId, orderNumber, onClose }: Props) {
  const [order, setOrder] = useState<ReservationOrder | null>(null);
  const [lineId, setLineId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const selectedLine = useMemo(
    () => order?.items.find((item) => item.id === lineId),
    [lineId, order],
  );
  const selectedLocationId = selectedLine?.eligibleLocations.some(
    (location) => location.id === locationId,
  )
    ? locationId
    : selectedLine?.eligibleLocations[0]?.id || "";
  const selectedLocation = selectedLine?.eligibleLocations.find(
    (location) => location.id === selectedLocationId,
  );

  const fetchOrder = useCallback(async (): Promise<ReservationOrder> => {
    const response = await apiFetch(
      `${API}/orders/sales/${orderId}/reservations`,
      {
        cache: "no-store",
      },
    );
    const data: ReservationOrder & { message?: string } = await response.json();
    if (!response.ok)
      throw new Error(data.message || "Unable to load reservation data.");
    return data;
  }, [orderId]);

  const applyOrder = useCallback((data: ReservationOrder) => {
    setOrder(data);
    setLineId((current) =>
      data.items.some((item) => item.id === current)
        ? current
        : data.items[0]?.id || "",
    );
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      applyOrder(await fetchOrder());
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to load reservation data.",
      );
    } finally {
      setLoading(false);
    }
  }, [applyOrder, fetchOrder]);

  useEffect(() => {
    let active = true;
    void fetchOrder()
      .then((data) => {
        if (active) applyOrder(data);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Unable to load reservation data.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [applyOrder, fetchOrder]);

  async function reserve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedLine || !selectedLocation) return;
    const requested = Number(quantity);
    if (
      !Number.isFinite(requested) ||
      requested <= 0 ||
      requested > Number(selectedLocation.availableQuantity) ||
      requested > Number(selectedLine.unreservedQuantity)
    ) {
      setError(
        "Quantity must be positive and within both available stock and the unreserved order quantity.",
      );
      return;
    }
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const response = await apiFetch(
        `${API}/orders/sales/${orderId}/reservations`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            salesOrderItemId: selectedLine.id,
            locationId: selectedLocationId,
            quantity: requested,
          }),
        },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.message || "Unable to create reservation.");
      setSuccess("Stock reserved for this order line.");
      setQuantity("1");
      await load();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to create reservation.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-3">
      <section
        aria-labelledby="reservation-title"
        className="my-auto max-h-[94vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl"
      >
        <header className="sticky top-0 flex items-center justify-between border-b bg-white p-5">
          <div>
            <h2 id="reservation-title" className="font-bold">
              Reservations · {orderNumber}
            </h2>
            <p className="text-sm text-slate-500">
              Reserve only available stock for confirmed order lines.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reservations"
            className="rounded-lg p-2"
          >
            <X size={18} />
          </button>
        </header>
        <div className="space-y-5 p-5">
          {error && (
            <p
              role="alert"
              className="rounded-lg bg-red-50 p-3 text-sm text-red-700"
            >
              {error}
            </p>
          )}
          {success && (
            <p
              role="status"
              className="rounded-lg bg-green-50 p-3 text-sm text-green-700"
            >
              {success}
            </p>
          )}
          {loading ? (
            <p
              role="status"
              className="py-8 text-center text-sm text-slate-500"
            >
              Loading order reservations…
            </p>
          ) : error && !order ? (
            <div className="text-center">
              <button
                type="button"
                onClick={() => void load()}
                className="rounded-lg border px-4 py-2 text-sm"
              >
                Retry
              </button>
            </div>
          ) : !order?.items.length ? (
            <p className="rounded-lg bg-slate-50 p-5 text-center text-sm text-slate-600">
              This order has no lines to reserve.
            </p>
          ) : (
            <>
              <form
                onSubmit={reserve}
                className="grid gap-3 rounded-xl border bg-slate-50 p-4 sm:grid-cols-2"
              >
                <label className="text-sm font-semibold">
                  Order line
                  <select
                    required
                    value={lineId}
                    onChange={(event) => {
                      setError("");
                      setLineId(event.target.value);
                    }}
                    className="mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 font-normal"
                  >
                    {order.items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.product.name} · {item.product.sku} ·{" "}
                        {item.unreservedQuantity} unreserved
                      </option>
                    ))}
                  </select>
                  {selectedLine && (
                    <span className="mt-1 block text-xs font-normal text-slate-500">
                      Ordered {selectedLine.orderedQuantity} · reserved{" "}
                      {selectedLine.alreadyReservedQuantity} · remaining to
                      reserve {selectedLine.unreservedQuantity}
                    </span>
                  )}
                </label>
                <label className="text-sm font-semibold">
                  Eligible location
                  <select
                    required
                    value={selectedLocationId}
                    onChange={(event) => {
                      setError("");
                      setLocationId(event.target.value);
                    }}
                    disabled={!selectedLine?.eligibleLocations.length}
                    className="mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 font-normal disabled:bg-slate-100"
                  >
                    {!selectedLine?.eligibleLocations.length && (
                      <option value="">No available stock locations</option>
                    )}
                    {selectedLine?.eligibleLocations.map((location) => (
                      <option key={location.id} value={location.id}>
                        {location.warehouseName} · {location.code} · available{" "}
                        {location.availableQuantity}
                      </option>
                    ))}
                  </select>
                  {selectedLocation && (
                    <span className="mt-1 block text-xs font-normal text-slate-500">
                      Available stock: {selectedLocation.availableQuantity}
                    </span>
                  )}
                </label>
                <label className="text-sm font-semibold">
                  Reservation quantity
                  <input
                    aria-label="Reservation quantity"
                    required
                    type="number"
                    min="0.001"
                    step="0.001"
                    max={
                      selectedLocation && selectedLine
                        ? Math.min(
                            Number(selectedLocation.availableQuantity),
                            Number(selectedLine.unreservedQuantity),
                          )
                        : undefined
                    }
                    value={quantity}
                    onChange={(event) => {
                      setError("");
                      setQuantity(event.target.value);
                    }}
                    disabled={!selectedLocation}
                    className="mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 font-normal disabled:bg-slate-100"
                  />
                </label>
                <div className="flex items-end">
                  <LoadingButton
                    type="submit"
                    pending={saving}
                    pendingLabel="Reserving…"
                    disabled={
                      !selectedLocation ||
                      !Number(selectedLine?.unreservedQuantity)
                    }
                    className="w-full rounded-lg bg-blue-600 px-4 py-2.5 font-semibold text-white disabled:opacity-40"
                  >
                    Create Reservation
                  </LoadingButton>
                </div>
                {selectedLine &&
                  !selectedLine.eligibleLocations.length &&
                  Number(selectedLine.unreservedQuantity) > 0 && (
                    <p className="text-sm text-amber-700 sm:col-span-2">
                      No active location has available stock for this product.
                    </p>
                  )}
                {selectedLine &&
                  Number(selectedLine.unreservedQuantity) <= 0 && (
                    <p className="text-sm text-slate-600 sm:col-span-2">
                      The remaining order quantity is already reserved or
                      shipped.
                    </p>
                  )}
              </form>
              <section aria-labelledby="reservation-history">
                <h3 id="reservation-history" className="mb-2 font-semibold">
                  Reservation history
                </h3>
                <div className="space-y-3">
                  {order.items.map((item) => (
                    <article key={item.id} className="rounded-lg border p-3">
                      <h4 className="text-sm font-semibold">
                        {item.product.name} · {item.product.sku}
                      </h4>
                      {item.reservations.length ? (
                        <ul className="mt-2 divide-y">
                          {item.reservations.map((reservation) => (
                            <li
                              key={reservation.id}
                              className="flex flex-wrap justify-between gap-2 py-2 text-xs text-slate-600"
                            >
                              <span>
                                {reservation.warehouseName} ·{" "}
                                {reservation.locationCode} · quantity{" "}
                                {reservation.quantity} · remaining{" "}
                                {reservation.remainingQuantity}
                              </span>
                              <span className="font-medium">
                                {reservation.status}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-2 text-xs text-slate-500">
                          No reservation history for this line.
                        </p>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
        <footer className="flex justify-end border-t bg-slate-50 p-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border bg-white px-4 py-2.5"
          >
            Close
          </button>
        </footer>
      </section>
    </div>
  );
}
