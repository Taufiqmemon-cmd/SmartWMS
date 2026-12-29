"use client";

import { ChangeEvent, FormEvent, useCallback, useEffect, useState } from "react";
import { Building2, Camera } from "lucide-react";
import { LoadingButton, PanelSkeleton } from "@/components/loading-system";
import { useAuthSession } from "@/components/auth-boundary";
import { useSystemSettings } from "@/components/system-settings-provider";
import { apiFetch } from "@/lib/api";

type Company = {
  companyName: string;
  registeredName: string;
  logo: string;
  gstin: string;
  pan: string;
  businessType: string;
  industry: string;
  website: string;
  email: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  currency: string;
  timezone: string;
  financialYearStart: string;
  dateFormat: string;
  purchaseOrderPrefix: string;
  salesOrderPrefix: string;
};

const currencies = ["INR", "USD", "EUR", "GBP", "AED"];
const zones = ["Asia/Kolkata", "UTC", "America/New_York", "America/Los_Angeles", "Europe/London", "Europe/Berlin", "Asia/Dubai", "Asia/Singapore"];
const input = "mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800";

export default function CompanyProfilePage() {
  const { user } = useAuthSession();
  const { refresh } = useSystemSettings();
  const [company, setCompany] = useState<Company | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const canEdit = user?.role === "ADMIN";

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await apiFetch("/company-profile");
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.message === "string" ? body.message : "Could not load company profile.");
      setCompany(body as Company);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load company profile.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  function change<K extends keyof Company>(key: K, value: Company[K]) {
    setCompany((current) => current ? { ...current, [key]: value } : current);
    setError("");
    setSuccess("");
  }

  async function uploadLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !company) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 1024 * 1024) {
      setError("Choose a PNG, JPEG, or WebP logo no larger than 1 MB.");
      event.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string"
      ? change("logo", reader.result)
      : setError("Could not read the selected logo.");
    reader.onerror = () => setError("Could not read the selected logo.");
    reader.readAsDataURL(file);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!company || !canEdit || saving) return;
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const response = await apiFetch("/company-profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(company),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.message === "string" ? body.message : "Company profile update failed.");
      setCompany(body as Company);
      await refresh();
      setSuccess("Company profile saved. Company locale and document prefixes are now active.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Company profile update failed.");
    } finally {
      setSaving(false);
    }
  }

  const textField = (key: keyof Company, label: string, maxLength = 150) => (
    <label key={key} className="text-sm font-medium text-slate-700">{label}
      <input maxLength={maxLength} disabled={!canEdit || saving} value={String(company?.[key] ?? "")} onChange={(event) => change(key, event.target.value)} className={input} />
    </label>
  );

  return <main className="min-h-screen bg-slate-50 px-4 py-6 pb-24 sm:px-6 sm:py-8 lg:px-8">
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="flex items-start gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800"><Building2 /></span><div><p className="text-sm font-semibold text-emerald-800">Administration</p><h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Company profile</h1><p className="mt-1 text-sm text-slate-600">Business identity and document settings for this SmartWMS workspace.</p></div></header>
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</p>}
      {success && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{success}</p>}
      {loading || !company ? <PanelSkeleton className="h-[700px]" /> : <form onSubmit={save} className="space-y-5">
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <h2 className="font-semibold text-slate-900">Company information</h2>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <div className="flex h-20 w-32 items-center justify-center overflow-hidden rounded-lg border bg-slate-50">{company.logo ? <img src={company.logo} alt="Company logo" className="h-full w-full object-contain" /> : <span className="text-sm text-slate-400">No logo</span>}</div>
            {canEdit && <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-medium"><Camera size={16} />Upload logo<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => void uploadLogo(event)} /></label>}
            <span className="text-xs text-slate-500">PNG, JPEG or WebP · up to 1 MB</span>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {textField("companyName", "Company name", 100)}
            {textField("registeredName", "Registered company name")}
            {textField("gstin", "GSTIN", 15)}
            {textField("pan", "PAN", 10)}
            {textField("businessType", "Business type", 80)}
            {textField("industry", "Industry", 80)}
            {textField("website", "Website", 200)}
            {textField("email", "Company email", 254)}
            {textField("phone", "Company phone", 30)}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <h2 className="font-semibold text-slate-900">Address</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {textField("addressLine1", "Address line 1")}
            {textField("addressLine2", "Address line 2")}
            {textField("city", "City", 80)}
            {textField("state", "State", 80)}
            {textField("country", "Country", 80)}
            {textField("postalCode", "Postal code", 20)}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <h2 className="font-semibold text-slate-900">Business configuration</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium text-slate-700">Default currency<select disabled={!canEdit || saving} value={company.currency} onChange={(event) => change("currency", event.target.value)} className={input}>{currencies.map((currency) => <option key={currency}>{currency}</option>)}</select></label>
            <label className="text-sm font-medium text-slate-700">Time zone<input list="company-timezones" disabled={!canEdit || saving} value={company.timezone} onChange={(event) => change("timezone", event.target.value)} className={input} /><datalist id="company-timezones">{zones.map((zone) => <option key={zone}>{zone}</option>)}</datalist></label>
            <label className="text-sm font-medium text-slate-700">Financial year start (MM-DD)<input required pattern="(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])" disabled={!canEdit || saving} value={company.financialYearStart} onChange={(event) => change("financialYearStart", event.target.value)} className={input} /></label>
            <label className="text-sm font-medium text-slate-700">Date format<select disabled={!canEdit || saving} value={company.dateFormat} onChange={(event) => change("dateFormat", event.target.value)} className={input}><option>DD MMM YYYY</option><option>MM/DD/YYYY</option><option>YYYY-MM-DD</option></select></label>
            <label className="text-sm font-medium text-slate-700">Purchase order prefix<input required maxLength={20} disabled={!canEdit || saving} value={company.purchaseOrderPrefix} onChange={(event) => change("purchaseOrderPrefix", event.target.value)} className={input} /></label>
            <label className="text-sm font-medium text-slate-700">Sales order prefix<input required maxLength={20} disabled={!canEdit || saving} value={company.salesOrderPrefix} onChange={(event) => change("salesOrderPrefix", event.target.value)} className={input} /></label>
          </div>
        </section>
        {!canEdit && <p className="text-sm text-slate-600">Company profile editing is restricted to administrators.</p>}
        {canEdit && <div className="flex justify-end"><LoadingButton type="submit" pending={saving} pendingLabel="Saving company profile…" className="min-h-11 rounded-lg bg-emerald-800 px-5 font-semibold text-white">Save company profile</LoadingButton></div>}
      </form>}
    </div>
  </main>;
}
