"use client";

import { AlertCircle, Building2, CheckCircle2, Eye, Pencil, Plus, RefreshCw, Search, UserRoundX, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useAuthSession } from "@/components/auth-boundary";
import { LoadingButton, MetricSkeletonGrid, TableSkeletonRows } from "@/components/loading-system";
import { apiFetch } from "@/lib/api";
import { useImportModuleRefresh } from "@/lib/import-sync";
import { useSystemSettings } from "@/components/system-settings-provider";

type Customer = {
  id: string;
  code: string;
  name: string;
  contactPerson?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  taxNumber?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  _count?: { salesOrders: number };
  salesOrders?: { id: string; orderNumber: string; status: string }[];
};

type CustomerForm = Omit<Customer, "id" | "createdAt" | "updatedAt" | "_count" | "salesOrders">;

const emptyForm: CustomerForm = {
  code: "",
  name: "",
  contactPerson: "",
  email: "",
  phone: "",
  address: "",
  city: "",
  state: "",
  country: "",
  taxNumber: "",
  isActive: true,
};

const pageSize = 10;

async function responseError(response: Response, fallback: string): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (typeof body === "object" && body !== null && "message" in body) {
      const message = (body as { message?: unknown }).message;
      if (typeof message === "string") return message;
      if (Array.isArray(message) && message.every((item) => typeof item === "string")) {
        return message.join(", ");
      }
    }
  } catch {
    return fallback;
  }
  return fallback;
}

function customerForm(customer?: Customer): CustomerForm {
  if (!customer) return { ...emptyForm };
  return {
    code: customer.code,
    name: customer.name,
    contactPerson: customer.contactPerson ?? "",
    email: customer.email ?? "",
    phone: customer.phone ?? "",
    address: customer.address ?? "",
    city: customer.city ?? "",
    state: customer.state ?? "",
    country: customer.country ?? "",
    taxNumber: customer.taxNumber ?? "",
    isActive: customer.isActive,
  };
}

export function CustomersPageClient() {
  const { formatDateTime } = useSystemSettings();
  const { user } = useAuthSession();
  const canEdit = ["ADMIN", "MANAGER", "SUPERVISOR"].includes(user?.role ?? "");
  const canDeactivate = user?.role === "ADMIN" || user?.role === "MANAGER";
  const [rows, setRows] = useState<Customer[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("active");
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [detail, setDetail] = useState<Customer | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [form, setForm] = useState<CustomerForm>({ ...emptyForm });
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const request = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        status,
        page: String(page),
        pageSize: String(pageSize),
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      const response = await apiFetch(`/customers?${params}`, { cache: "no-store" });
      if (!response.ok) throw new Error(await responseError(response, "Unable to load customers."));
      const data: unknown = await response.json();
      if (
        typeof data !== "object" ||
        data === null ||
        !("data" in data) ||
        !Array.isArray(data.data) ||
        !("total" in data) ||
        typeof data.total !== "number" ||
        !("pageCount" in data) ||
        typeof data.pageCount !== "number"
      ) {
        throw new Error("The customer API returned an invalid paginated response.");
      }
      if (request === requestId.current) {
        setRows(data.data as Customer[]);
        setTotal(data.total);
        setPageCount(data.pageCount);
      }
    } catch (caught) {
      if (request === requestId.current) {
        setError(caught instanceof Error ? caught.message : "Unable to load customers.");
      }
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, [page, search, status]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 180);
    return () => window.clearTimeout(timer);
  }, [load]);

  useImportModuleRefresh(["customers"], () => void load());

  const activeCount = rows.filter((customer) => customer.isActive).length;

  function openForm(customer?: Customer) {
    setEditing(customer ?? null);
    setForm(customerForm(customer));
    setError("");
    setSuccess("");
    setShowForm(true);
  }

  function closeForm() {
    if (saving) return;
    setShowForm(false);
    setEditing(null);
    setForm({ ...emptyForm });
  }

  async function viewDetails(customer: Customer) {
    setDetail(customer);
    setDetailLoading(true);
    setError("");
    try {
      const response = await apiFetch(`/customers/${customer.id}`, { cache: "no-store" });
      if (!response.ok) throw new Error(await responseError(response, "Unable to load customer details."));
      const data: unknown = await response.json();
      if (typeof data !== "object" || data === null || !("id" in data)) {
        throw new Error("The customer details API returned an invalid response.");
      }
      setDetail(data as Customer);
    } catch (caught) {
      setDetail(null);
      setError(caught instanceof Error ? caught.message : "Unable to load customer details.");
    } finally {
      setDetailLoading(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSuccess("");
    const { isActive, ...customerFields } = form;
    const payload = {
      ...customerFields,
      ...(canDeactivate ? { isActive } : {}),
      code: form.code.trim(),
      name: form.name.trim(),
      contactPerson: form.contactPerson?.trim() || null,
      email: form.email?.trim() || null,
      phone: form.phone?.trim() || null,
      address: form.address?.trim() || null,
      city: form.city?.trim() || null,
      state: form.state?.trim() || null,
      country: form.country?.trim() || null,
      taxNumber: form.taxNumber?.trim() || null,
    };

    try {
      const response = await apiFetch(editing ? `/customers/${editing.id}` : "/customers", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error(await responseError(response, "Unable to save customer."));
      setShowForm(false);
      setEditing(null);
      setForm({ ...emptyForm });
      setSuccess(editing ? "Customer updated." : "Customer created.");
      setPage(1);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to save customer.");
    } finally {
      setSaving(false);
    }
  }

  async function deactivate(customer: Customer) {
    if (!canDeactivate || actionId) return;
    if (!window.confirm(`Deactivate ${customer.name}? Existing sales orders will be preserved.`)) return;
    setActionId(customer.id);
    setError("");
    setSuccess("");
    try {
      const response = await apiFetch(`/customers/${customer.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await responseError(response, "Unable to deactivate customer."));
      setSuccess("Customer deactivated. Historical orders were preserved.");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to deactivate customer.");
    } finally {
      setActionId(null);
    }
  }

  async function reactivate(customer: Customer) {
    if (!canEdit || actionId) return;
    setActionId(customer.id);
    setError("");
    setSuccess("");
    try {
      const response = await apiFetch(`/customers/${customer.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: true }),
      });
      if (!response.ok) throw new Error(await responseError(response, "Unable to reactivate customer."));
      setSuccess("Customer reactivated.");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to reactivate customer.");
    } finally {
      setActionId(null);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:p-6">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">SmartWMS / Sales</p>
            <h1 className="flex items-center gap-3 text-2xl font-bold text-slate-900">
              <Building2 className="text-blue-600" /> Customers
            </h1>
            <p className="mt-1 text-sm text-slate-500">Manage customer profiles and sales relationships.</p>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={() => openForm()}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              <Plus size={17} /> Add Customer
            </button>
          )}
        </header>

        {error && (
          <div role="alert" className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <AlertCircle size={18} />
            <span>{error}</span>
            <button type="button" onClick={() => void load()} className="ml-auto underline">Retry</button>
          </div>
        )}
        {success && (
          <div role="status" className="flex gap-2 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800">
            <CheckCircle2 size={18} />
            <span>{success}</span>
            <button type="button" onClick={() => setSuccess("")} aria-label="Dismiss message" className="ml-auto">
              <X size={16} />
            </button>
          </div>
        )}

        {loading && <MetricSkeletonGrid count={2} desktopColumns={3} />}
        <section className={loading ? "hidden" : "grid gap-3 sm:grid-cols-2"}>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-sm text-slate-500">Customers matching filters</p>
            <p className="mt-2 text-2xl font-bold text-slate-900">{total}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-sm text-slate-500">Active customers on this page</p>
            <p className="mt-2 text-2xl font-bold text-slate-900">{activeCount}</p>
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center">
            <label className="relative min-w-0 flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                aria-label="Search customers"
                value={search}
                onChange={(event) => {
                  setPage(1);
                  setSearch(event.target.value);
                }}
                placeholder="Search code, name, contact, email, phone..."
                className="w-full rounded-lg border border-slate-200 py-2.5 pl-9 pr-3 text-sm"
              />
            </label>
            <select
              aria-label="Filter customer status"
              value={status}
              onChange={(event) => {
                setPage(1);
                setStatus(event.target.value);
              }}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm"
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="all">All statuses</option>
            </select>
            <button
              type="button"
              onClick={() => void load()}
              aria-label="Refresh customers"
              className="inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-200 px-3 py-2.5"
            >
              <RefreshCw size={16} />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  {["Customer", "Code", "Contact", "Location", "Sales orders", "Status", "Actions"].map((label) => (
                    <th key={label} className="px-4 py-3">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((customer) => (
                  <tr key={customer.id} className="hover:bg-slate-50">
                    <td className="px-4 py-4 font-semibold text-slate-900">{customer.name}</td>
                    <td className="px-4 py-4 font-mono text-xs">{customer.code}</td>
                    <td className="px-4 py-4">
                      <div>{customer.contactPerson || "—"}</div>
                      <div className="text-xs text-slate-500">{customer.email || customer.phone || ""}</div>
                    </td>
                    <td className="px-4 py-4">{[customer.city, customer.state, customer.country].filter(Boolean).join(", ") || "—"}</td>
                    <td className="px-4 py-4">{customer._count?.salesOrders ?? 0}</td>
                    <td className="px-4 py-4">
                      <span className={`rounded-full px-2.5 py-1 text-xs ${customer.isActive ? "bg-green-50 text-green-700" : "bg-slate-100 text-slate-600"}`}>
                        {customer.isActive ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => void viewDetails(customer)}
                          aria-label={`View ${customer.name}`}
                          className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-2 text-xs"
                        >
                          <Eye size={14} /> View
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openForm(customer)}
                            aria-label={`Edit ${customer.name}`}
                            className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-2 text-xs"
                          >
                            <Pencil size={14} /> Edit
                          </button>
                        )}
                        {canDeactivate && customer.isActive && (
                          <LoadingButton
                            pending={actionId === customer.id}
                            pendingLabel="Deactivating…"
                            disabled={Boolean(actionId) && actionId !== customer.id}
                            onClick={() => void deactivate(customer)}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 px-2.5 py-2 text-xs text-amber-800"
                          >
                            <UserRoundX size={14} /> Deactivate
                          </LoadingButton>
                        )}
                        {canDeactivate && !customer.isActive && (
                          <LoadingButton
                            pending={actionId === customer.id}
                            pendingLabel="Reactivating…"
                            disabled={Boolean(actionId) && actionId !== customer.id}
                            onClick={() => void reactivate(customer)}
                            className="rounded-lg border border-green-200 px-2.5 py-2 text-xs text-green-800"
                          >
                            Reactivate
                          </LoadingButton>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {!loading && !rows.length && (
                  <tr>
                    <td colSpan={7} className="p-12 text-center text-slate-500">
                      {search ? "No customers match your search." : "No customers in this status view yet."}
                    </td>
                  </tr>
                )}
                <TableSkeletonRows columns={7} active={loading} />
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-3 border-t border-slate-100 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
            <span>
              {total
                ? `Showing ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total} customers`
                : "0 customers"}
              {" · "}Page {page} of {pageCount}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((current) => current - 1)}
                className="rounded-lg border px-3 py-2 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= pageCount || loading}
                onClick={() => setPage((current) => current + 1)}
                className="rounded-lg border px-3 py-2 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </section>
      </div>

      {showForm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-3"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) closeForm();
          }}
        >
          <form onSubmit={save} className="my-auto max-h-[95vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
            <div className="sticky top-0 flex items-center justify-between border-b bg-white p-5">
              <div>
                <h2 className="font-bold">{editing ? "Edit Customer" : "Add Customer"}</h2>
                <p className="text-sm text-slate-500">Customer code and name are required.</p>
              </div>
              <button type="button" onClick={closeForm} aria-label="Close customer form" className="rounded-lg p-2 hover:bg-slate-100">
                <X size={18} />
              </button>
            </div>
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              {([
                ["code", "Customer Code *"],
                ["name", "Customer Name *"],
                ["contactPerson", "Contact Person"],
                ["email", "Email"],
                ["phone", "Phone"],
                ["taxNumber", "Tax Number"],
                ["address", "Address"],
                ["city", "City"],
                ["state", "State"],
                ["country", "Country"],
              ] as const).map(([field, label]) => (
                <label key={field} className="text-sm font-semibold text-slate-700">
                  {label}
                  <input
                    required={field === "code" || field === "name"}
                    type={field === "email" ? "email" : "text"}
                    value={form[field] ?? ""}
                    onChange={(event) => setForm((current) => ({ ...current, [field]: event.target.value }))}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal"
                  />
                </label>
              ))}
              {canDeactivate && (
                <label className="flex items-center gap-2 text-sm sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(event) => setForm((current) => ({ ...current, isActive: event.target.checked }))}
                  />
                  Active customer
                </label>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t bg-slate-50 p-4">
              <button type="button" onClick={closeForm} className="rounded-lg border bg-white px-4 py-2.5">Cancel</button>
              <LoadingButton
                type="submit"
                pending={saving}
                pendingLabel="Saving customer…"
                className="rounded-lg bg-blue-600 px-4 py-2.5 font-semibold text-white disabled:opacity-50"
              >
                Save Customer
              </LoadingButton>
            </div>
          </form>
        </div>
      )}

      {detail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDetail(null);
          }}
        >
          <section aria-labelledby="customer-detail-heading" aria-busy={detailLoading} className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="customer-detail-heading" className="text-lg font-bold">{detail.name} · {detail.code}</h2>
                <p className="mt-1 text-sm text-slate-500">{detail.isActive ? "Active customer" : "Inactive customer"}</p>
              </div>
              <button type="button" onClick={() => setDetail(null)} aria-label="Close customer details" className="rounded-lg p-2 hover:bg-slate-100">
                <X size={18} />
              </button>
            </div>
            <dl className="mt-5 grid gap-4 sm:grid-cols-2">
              {[
                ["Contact person", detail.contactPerson],
                ["Email", detail.email],
                ["Phone", detail.phone],
                ["Tax number", detail.taxNumber],
                ["Address", detail.address],
                ["City", detail.city],
                ["State", detail.state],
                ["Country", detail.country],
                ["Sales orders", String(detail._count?.salesOrders ?? 0)],
                ["Created (IST)", detail.createdAt ? formatDateTime(detail.createdAt) : "—"],
                ["Last updated (IST)", detail.updatedAt ? formatDateTime(detail.updatedAt) : "—"],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</dt>
                  <dd className="mt-1 break-words text-sm text-slate-800">{value || "—"}</dd>
                </div>
              ))}
            </dl>
            {detailLoading && <p role="status" className="mt-4 text-sm text-slate-500">Loading sales history…</p>}
            {detail.salesOrders?.length ? (
              <div className="mt-6">
                <h3 className="font-semibold">Recent sales orders</h3>
                <ul className="mt-2 divide-y divide-slate-100">
                  {detail.salesOrders.map((order) => (
                    <li key={order.id} className="flex justify-between py-2 text-sm">
                      <span>{order.orderNumber}</span>
                      <span className="text-slate-500">{order.status}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
        </div>
      )}
    </main>
  );
}
