"use client";
import { useSystemSettings } from "@/components/system-settings-provider";

import {
  LoadingButton,
  MetricSkeletonGrid,
  TableSkeletonRows,
} from "@/components/loading-system";
import { apiFetch } from "@/lib/api";
import { getApiBaseUrl } from "@/lib/env.validation";
import { useImportModuleRefresh } from "@/lib/import-sync";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileDown,
  FileSpreadsheet,
  Package,
  Plus,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
const API = getApiBaseUrl();
type Product = {
  id: string;
  sku: string;
  productCode?: string | null;
  barcode?: string | null;
  name: string;
  description?: string | null;
  category?: string | null;
  brand?: string | null;
  unit: string;
  costPrice?: string | number | null;
  sellingPrice?: string | number | null;
  minimumStock?: string | number | null;
  maximumStock?: string | number | null;
  isActive: boolean;
  inventory?: Array<{
    quantity: string | number;
    reserved: string | number;
    location: { code: string; warehouse: { name: string } };
  }>;
  movements?: Array<{
    type: string;
    quantity: string | number;
    createdAt: string;
    warehouse: { name: string };
    reference?: string | null;
  }>;
  _count?: { inventory: number; movements: number };
};
type Summary = {
  total: number;
  active: number;
  inactive: number;
  totalSkus: number;
  categories: number;
  categoryNames: string[];
  brandNames: string[];
};
const blank = {
  sku: "",
  productCode: "",
  barcode: "",
  name: "",
  description: "",
  category: "",
  brand: "",
  unit: "PCS",
  costPrice: "",
  sellingPrice: "",
  minimumStock: "",
  maximumStock: "",
  isActive: true,
};

function isMissing(value: string | number | null | undefined) {
  return value == null || (typeof value === "string" && !value.trim());
}

function MissingValue({ field }: { field: string }) {
  return (
    <span
      aria-label={`${field} missing`}
      title={`${field} has no verified value`}
      className="inline-flex whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-sans text-[11px] font-medium text-amber-800"
    >
      Missing
    </span>
  );
}

export default function ProductsPage() {
  const { formatDate, formatCurrency } = useSystemSettings();
  const [rows, setRows] = useState<Product[]>([]);
  const [summary, setSummary] = useState<Summary>({
    total: 0,
    active: 0,
    inactive: 0,
    totalSkus: 0,
    categories: 0,
    categoryNames: [],
    brandNames: [],
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deactivatingId, setDeactivatingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [brand, setBrand] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [show, setShow] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [detail, setDetail] = useState<Product | null>(null);
  const [form, setForm] = useState(blank);
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const q = new URLSearchParams({
        search,
        page: String(page),
        pageSize: "20",
        ...(category ? { category } : {}),
        ...(brand ? { brand } : {}),
        ...(status ? { status } : {}),
      });
      const [r, s] = await Promise.all([
        apiFetch(`${API}/products?${q}`, { cache: "no-store" }),
        apiFetch(`${API}/products/summary`, { cache: "no-store" }),
      ]);
      if (!r.ok || !s.ok)
        throw new Error(
          "Unable to load products. Check the API and database migration.",
        );
      const [d, totals] = await Promise.all([r.json(), s.json()]);
      setRows(d.data || []);
      setPageCount(d.pageCount || 1);
      setSummary(totals);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load products.");
    } finally {
      setLoading(false);
    }
  }, [search, category, brand, status, page]);
  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);
  useImportModuleRefresh(["products"], () => void load());
  const categories = summary.categoryNames;
  const brands = summary.brandNames;
  const missingFieldCounts = [
    {
      label: "Category",
      count: rows.filter((p) => isMissing(p.category)).length,
    },
    { label: "Brand", count: rows.filter((p) => isMissing(p.brand)).length },
    {
      label: "Barcode",
      count: rows.filter((p) => isMissing(p.barcode)).length,
    },
    {
      label: "Unit cost",
      count: rows.filter((p) => isMissing(p.costPrice)).length,
    },
    {
      label: "Selling price",
      count: rows.filter((p) => isMissing(p.sellingPrice)).length,
    },
  ].filter((field) => field.count > 0);
  const incompleteProductCount = rows.filter((p) =>
    [p.category, p.brand, p.barcode, p.costPrice, p.sellingPrice].some(
      isMissing,
    ),
  ).length;
  function reset() {
    setShow(false);
    setEditing(null);
    setForm(blank);
  }
  function openEdit(p?: Product) {
    setEditing(p || null);
    setForm(
      p
        ? {
            sku: p.sku,
            productCode: p.productCode || "",
            barcode: p.barcode || "",
            name: p.name,
            description: p.description || "",
            category: p.category || "",
            brand: p.brand || "",
            unit: p.unit,
            costPrice:
              p.costPrice === null || p.costPrice === undefined
                ? ""
                : String(p.costPrice),
            sellingPrice:
              p.sellingPrice === null || p.sellingPrice === undefined
                ? ""
                : String(p.sellingPrice),
            minimumStock:
              p.minimumStock === null || p.minimumStock === undefined
                ? ""
                : String(p.minimumStock),
            maximumStock:
              p.maximumStock === null || p.maximumStock === undefined
                ? ""
                : String(p.maximumStock),
            isActive: p.isActive,
          }
        : blank,
    );
    setShow(true);
    setError("");
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const data = {
        ...form,
        costPrice: form.costPrice === "" ? null : Number(form.costPrice),
        sellingPrice:
          form.sellingPrice === "" ? null : Number(form.sellingPrice),
        minimumStock:
          form.minimumStock === "" ? null : Number(form.minimumStock),
        maximumStock:
          form.maximumStock === "" ? null : Number(form.maximumStock),
        productCode: form.productCode || null,
        barcode: form.barcode || null,
        category: form.category || null,
        brand: form.brand || null,
        description: form.description || null,
      };
      const r = await apiFetch(
        editing ? `${API}/products/${editing.id}` : `${API}/products`,
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        },
      );
      const result = await r.json();
      if (!r.ok) throw new Error(result.message || "Unable to save product.");
      reset();
      setSuccess(editing ? "Product updated." : "Product created.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save product.");
    } finally {
      setSaving(false);
    }
  }
  async function view(p: Product) {
    try {
      const r = await apiFetch(`${API}/products/${p.id}`, {
        cache: "no-store",
      });
      if (!r.ok) throw new Error("Unable to load product details.");
      setDetail(await r.json());
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to load product details.",
      );
    }
  }
  async function deactivate(p: Product) {
    if (deactivatingId) return;
    if (
      !window.confirm(
        `Deactivate ${p.name}? Historical inventory and movement records will remain.`,
      )
    )
      return;
    setDeactivatingId(p.id);
    try {
      const r = await apiFetch(`${API}/products/${p.id}`, { method: "DELETE" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || "Unable to deactivate product.");
      setSuccess("Product deactivated; history preserved.");
      await load();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to deactivate product.",
      );
    } finally {
      setDeactivatingId(null);
    }
  }
  function exportCsv() {
    const cols = [
      "sku",
      "productCode",
      "name",
      "category",
      "brand",
      "barcode",
      "unit",
      "costPrice",
      "sellingPrice",
      "minimumStock",
      "maximumStock",
      "isActive",
    ];
    const q = (x: unknown) => `"${String(x ?? "").replaceAll('"', '""')}"`;
    const csv = [
      cols.map(q).join(","),
      ...rows.map((p) => cols.map((c) => q(p[c as keyof Product])).join(",")),
    ].join("\r\n");
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "smartwms-products.csv";
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <main className="min-h-screen bg-slate-50 p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-col gap-5 rounded-2xl border border-slate-200 bg-white p-5 xl:flex-row xl:items-end xl:justify-between">
          <div className="max-w-2xl">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              SmartWMS / Catalog
            </p>
            <h1 className="flex items-center gap-3 text-2xl font-bold">
              <Package className="text-emerald-700" /> Products &amp; SKUs
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Manage products, product codes, pricing, barcode references, and
              replenishment limits.
            </p>
          </div>
          <div className="grid w-full gap-2 sm:grid-cols-2 xl:flex xl:w-auto xl:flex-nowrap">
            <a
              download
              href="/templates/smartwms-product-import-template.csv"
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 xl:w-auto"
            >
              <FileDown size={17} />
              Download CSV template
            </a>
            <a
              download
              href="/templates/smartwms-product-demo-data.csv"
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 xl:w-auto"
            >
              <FileSpreadsheet size={17} />
              Download demo data
            </a>
            <button
              onClick={() => openEdit()}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-emerald-800 px-4 py-2.5 font-semibold text-white hover:bg-emerald-900 sm:col-span-2 xl:w-auto xl:col-span-auto"
            >
              <Plus size={17} />
              Add Product
            </button>
          </div>
        </header>
        {error && (
          <div
            role="alert"
            className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
          >
            <AlertCircle size={18} />
            {error}
            <button onClick={() => void load()} className="ml-auto underline">
              Retry
            </button>
          </div>
        )}
        {success && (
          <div
            role="status"
            className="flex gap-2 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800"
          >
            <CheckCircle2 size={18} />
            {success}
            <button onClick={() => setSuccess("")} className="ml-auto">
              <X size={16} />
            </button>
          </div>
        )}
        {loading && <MetricSkeletonGrid count={5} desktopColumns={5} />}
        <section
          className={
            loading ? "hidden" : "grid gap-3 sm:grid-cols-2 xl:grid-cols-5"
          }
        >
          {[
            { label: "Total Products", value: summary.total },
            { label: "Active Products", value: summary.active },
            { label: "Inactive Products", value: summary.inactive },
            { label: "Total SKUs", value: summary.totalSkus },
            { label: "Categories", value: summary.categories },
          ].map((x) => (
            <div key={x.label} className="rounded-xl border bg-white p-4">
              <p className="text-sm text-slate-500">{x.label}</p>
              <p className="mt-2 text-2xl font-bold">{x.value}</p>
            </div>
          ))}
        </section>
        {!loading && incompleteProductCount > 0 && (
          <div
            role="status"
            aria-label="Product master data gaps"
            className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"
          >
            <AlertCircle size={18} className="mt-0.5 shrink-0 text-amber-700" />
            <div>
              <p className="font-semibold">
                {incompleteProductCount} of {rows.length} products on this page
                need verified master data.
              </p>
              <p className="mt-1 text-amber-900">
                Missing values:{" "}
                {missingFieldCounts
                  .map((field) => `${field.label} (${field.count})`)
                  .join(", ")}
                . No values have been inferred.
              </p>
            </div>
          </div>
        )}
        <section className="overflow-hidden rounded-2xl border bg-white">
          <div className="grid gap-3 border-b p-4 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr_auto_auto]">
            <label className="relative">
              <Search
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                aria-label="Search products"
                value={search}
                onChange={(e) => {
                  setPage(1);
                  setSearch(e.target.value);
                }}
                placeholder="Search product, SKU, barcode..."
                className="w-full rounded-lg border py-2.5 pl-9 pr-3 text-sm"
              />
            </label>
            <select
              aria-label="Filter category"
              value={category}
              onChange={(e) => {
                setPage(1);
                setCategory(e.target.value);
              }}
              className="rounded-lg border bg-white px-3 py-2.5 text-sm"
            >
              <option value="">All categories</option>
              {categories.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <select
              aria-label="Filter brand"
              value={brand}
              onChange={(e) => {
                setPage(1);
                setBrand(e.target.value);
              }}
              className="rounded-lg border bg-white px-3 py-2.5 text-sm"
            >
              <option value="">All brands</option>
              {brands.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <select
              aria-label="Filter status"
              value={status}
              onChange={(e) => {
                setPage(1);
                setStatus(e.target.value);
              }}
              className="rounded-lg border bg-white px-3 py-2.5 text-sm"
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
            <button
              aria-label="Refresh"
              onClick={() => void load()}
              className="rounded-lg border px-3"
            >
              <RefreshCw size={16} />
            </button>
            <button
              onClick={exportCsv}
              className="inline-flex items-center justify-center gap-2 rounded-lg border px-3 text-sm"
            >
              <Download size={15} />
              CSV
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  {[
                    "Product",
                    "Code / SKU",
                    "Category / Brand",
                    "Barcode",
                    "Unit",
                    "Cost",
                    "Selling",
                    "Stock",
                    "Status",
                    "Actions",
                  ].map((x) => (
                    <th
                      key={x}
                      className={`px-3 py-3 ${["Cost", "Selling", "Stock"].includes(x) ? "text-right" : ""}`}
                    >
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-3 py-3">
                      <p className="font-semibold">{p.name}</p>
                      <p className="max-w-52 truncate text-xs text-slate-500">
                        {p.description || ""}
                      </p>
                    </td>
                    <td className="px-3 py-3">
                      <span className="font-mono text-xs">
                        {p.productCode || "—"}
                      </span>
                      <p className="font-mono text-xs text-slate-500">
                        {p.sku}
                      </p>
                    </td>
                    <td className="px-3 py-3">
                      {isMissing(p.category) ? (
                        <MissingValue field="Category" />
                      ) : (
                        p.category
                      )}
                      <p className="mt-1 text-xs text-slate-500">
                        {isMissing(p.brand) ? (
                          <MissingValue field="Brand" />
                        ) : (
                          p.brand
                        )}
                      </p>
                    </td>
                    <td className="px-3 py-3 font-mono text-xs">
                      {isMissing(p.barcode) ? (
                        <MissingValue field="Barcode" />
                      ) : (
                        p.barcode
                      )}
                    </td>
                    <td className="px-3 py-3">{p.unit}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                      {isMissing(p.costPrice) ? (
                        <MissingValue field="Unit cost" />
                      ) : (
                        formatCurrency(p.costPrice)
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                      {isMissing(p.sellingPrice) ? (
                        <MissingValue field="Selling price" />
                      ) : (
                        formatCurrency(p.sellingPrice)
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                      {p.inventory?.reduce(
                        (sum, row) => sum + Number(row.quantity),
                        0,
                      ) ?? 0}{" "}
                      units
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`rounded-full px-2 py-1 text-xs ${p.isActive ? "bg-green-50 text-green-700" : "bg-slate-100 text-slate-600"}`}
                      >
                        {p.isActive ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex gap-1">
                        <button
                          onClick={() => void view(p)}
                          className="rounded border px-2 py-1.5 text-xs"
                        >
                          View
                        </button>
                        <button
                          onClick={() => openEdit(p)}
                          className="rounded border px-2 py-1.5 text-xs"
                        >
                          Edit
                        </button>
                        {p.isActive && (
                          <LoadingButton
                            pending={deactivatingId === p.id}
                            pendingLabel="Deactivating…"
                            disabled={
                              Boolean(deactivatingId) && deactivatingId !== p.id
                            }
                            onClick={() => void deactivate(p)}
                            className="rounded border border-amber-100 px-2 py-1.5 text-xs text-amber-700"
                          >
                            Deactivate
                          </LoadingButton>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {!loading && !rows.length && (
                  <tr>
                    <td
                      colSpan={10}
                      className="p-12 text-center text-slate-500"
                    >
                      No products match these filters.
                    </td>
                  </tr>
                )}
                <TableSkeletonRows columns={10} active={loading} />
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t p-4 text-sm">
            <span>
              {summary.total} products · page {page} of {pageCount}
            </span>
            <div className="flex gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="rounded border px-3 py-2 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                disabled={page >= pageCount}
                onClick={() => setPage((p) => p + 1)}
                className="rounded border px-3 py-2 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </section>
      </div>
      {show && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-3">
          <form
            onSubmit={save}
            className="my-auto max-h-[94vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl"
          >
            <div className="sticky top-0 flex items-center justify-between border-b bg-white p-5">
              <div>
                <h2 className="font-bold">
                  {editing ? "Edit Product" : "Add Product"}
                </h2>
                <p className="text-sm text-slate-500">
                  SKU is unique. Prices and stock thresholds are optional.
                </p>
              </div>
              <button type="button" onClick={reset} aria-label="Close">
                <X />
              </button>
            </div>
            <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
              {(
                [
                  ["name", "Product Name *", "text"],
                  ["productCode", "Product Code", "text"],
                  ["sku", "SKU *", "text"],
                  ["category", "Category", "text"],
                  ["brand", "Brand", "text"],
                  ["unit", "Unit of Measure", "text"],
                  ["barcode", "Barcode", "text"],
                  ["costPrice", "Cost Price", "number"],
                  ["sellingPrice", "Selling Price", "number"],
                  ["minimumStock", "Minimum Stock", "number"],
                  ["maximumStock", "Maximum Stock", "number"],
                ] as const
              ).map(([key, label, inputType]) => (
                <label key={key} className="text-sm font-semibold">
                  {label}
                  <input
                    required={key === "name" || key === "sku"}
                    type={inputType}
                    min={inputType === "number" ? 0 : undefined}
                    step={
                      inputType === "number"
                        ? key === "minimumStock" || key === "maximumStock"
                          ? "0.001"
                          : "0.01"
                        : undefined
                    }
                    value={form[key]}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, [key]: e.target.value }))
                    }
                    className="mt-1.5 w-full rounded-lg border px-3 py-2.5 font-normal"
                  />
                </label>
              ))}
              <label className="flex items-center gap-2 self-end pb-3 text-sm">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, isActive: e.target.checked }))
                  }
                />
                Active product
              </label>
              <label className="text-sm font-semibold sm:col-span-2 lg:col-span-3">
                Description
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, description: e.target.value }))
                  }
                  className="mt-1.5 w-full rounded-lg border p-3 font-normal"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t bg-slate-50 p-4">
              <button
                type="button"
                onClick={reset}
                className="rounded-lg border bg-white px-4 py-2.5"
              >
                Cancel
              </button>
              <LoadingButton
                type="submit"
                pending={saving}
                pendingLabel="Saving product…"
                className="rounded-lg bg-blue-600 px-4 py-2.5 font-semibold text-white disabled:opacity-40"
              >
                Save Product
              </LoadingButton>
            </div>
          </form>
        </div>
      )}
      {detail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDetail(null);
          }}
        >
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5">
            <div className="flex justify-between">
              <div>
                <h2 className="text-lg font-bold">
                  {detail.name} · {detail.sku}
                </h2>
                <p className="text-sm text-slate-500">
                  {detail.productCode || "No product code"} ·{" "}
                  {detail.barcode || "No barcode"}
                </p>
              </div>
              <button onClick={() => setDetail(null)} aria-label="Close">
                <X />
              </button>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <p>Category: {detail.category || "—"}</p>
              <p>Brand: {detail.brand || "—"}</p>
              <p>Cost: {formatCurrency(detail.costPrice)}</p>
              <p>Selling: {formatCurrency(detail.sellingPrice)}</p>
              <p>Minimum stock: {detail.minimumStock ?? "—"}</p>
              <p>Maximum stock: {detail.maximumStock ?? "—"}</p>
            </div>
            <h3 className="mt-5 font-semibold">Stock across locations</h3>
            {detail.inventory?.length ? (
              detail.inventory.map((i, index) => (
                <p
                  key={index}
                  className="flex justify-between border-b py-2 text-sm"
                >
                  <span>
                    {i.location.warehouse.name} · {i.location.code}
                  </span>
                  <span>
                    {i.quantity} · reserved {i.reserved}
                  </span>
                </p>
              ))
            ) : (
              <p className="mt-2 text-sm text-slate-500">No inventory.</p>
            )}
            <h3 className="mt-5 font-semibold">Recent stock movements</h3>
            {detail.movements?.length ? (
              detail.movements.map((m, index) => (
                <p
                  key={index}
                  className="flex justify-between border-b py-2 text-sm"
                >
                  <span>
                    {m.type} · {m.reference || m.warehouse.name}
                  </span>
                  <span>
                    {m.quantity} · {formatDate(m.createdAt)}
                  </span>
                </p>
              ))
            ) : (
              <p className="mt-2 text-sm text-slate-500">No movements.</p>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
