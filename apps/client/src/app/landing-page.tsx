"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowRight,
  BarChart3,
  Boxes,
  ClipboardCheck,
  ClipboardList,
  FileInput,
  MapPin,
  Menu,
  Package,
  PackagePlus,
  Truck,
  Warehouse,
  X,
} from "lucide-react";

const navigation = [
  { href: "#home", label: "Home" },
  { href: "#features", label: "Features" },
  { href: "#about", label: "About" },
  { href: "#contact", label: "Contact" },
];

const features = [
  {
    icon: Boxes,
    title: "Inventory Management",
    description: "Track stock balances, reservations, availability and recorded movements across locations.",
  },
  {
    icon: Warehouse,
    title: "Warehouse & Location Management",
    description: "Organize warehouses and their locations with a clear view of where stock belongs.",
  },
  {
    icon: Package,
    title: "Product Management",
    description: "Maintain product details, SKUs, units and the catalog used by warehouse workflows.",
  },
  {
    icon: ClipboardList,
    title: "Orders & Shipments",
    description: "Manage purchase and sales orders, then follow shipment status through the workflow.",
  },
  {
    icon: ClipboardCheck,
    title: "Stock Audits",
    description: "Record stock counts, review discrepancies and follow audit progress.",
  },
  {
    icon: PackagePlus,
    title: "Replenishment",
    description: "Review stock levels against configured minimums and prepare replenishment drafts.",
  },
  {
    icon: BarChart3,
    title: "Analytics & Reports",
    description: "Explore operational summaries and reports based on your workspace data.",
  },
  {
    icon: FileInput,
    title: "Centralized Data Import",
    description: "Prepare and validate supported data imports from one place before submitting them.",
  },
];

function DashboardPreview() {
  return (
    <div
      role="region"
      aria-label="Illustrative SmartWMS dashboard preview. Sign in to view your workspace data."
      className="relative mx-auto w-full max-w-xl"
    >
      <div aria-hidden="true" className="absolute -inset-5 rounded-[2rem] bg-emerald-200/50 blur-3xl" />
      <div className="relative overflow-hidden rounded-2xl border border-white/80 bg-white shadow-[0_28px_90px_-36px_rgba(6,78,59,0.5)]">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-800 text-amber-200">
              <Warehouse size={18} />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900">Workspace overview</p>
              <p className="text-xs text-slate-500">SmartWMS dashboard</p>
            </div>
          </div>
          <span className="rounded-full border border-emerald-100 bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-emerald-800">
            Preview
          </span>
        </div>

        <div className="space-y-4 bg-slate-50/80 p-4 sm:p-5">
          <div className="grid grid-cols-3 gap-3">
            {[
              { label: "Inventory", icon: Boxes },
              { label: "Orders", icon: ClipboardList },
              { label: "Warehouses", icon: Warehouse },
            ].map(({ label, icon: Icon }) => (
              <div key={label} className="rounded-xl border border-slate-200 bg-white p-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-800">
                  <Icon size={16} />
                </span>
                <p className="mt-3 text-[11px] font-medium text-slate-500">{label}</p>
                <p className="mt-1 text-xl font-bold text-slate-300" aria-hidden="true">—</p>
              </div>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr]">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-slate-800">Stock movement</p>
                  <p className="mt-1 text-[10px] text-slate-400">Operational activity at a glance</p>
                </div>
                <BarChart3 size={17} className="text-emerald-700" />
              </div>
              <div aria-hidden="true" className="mt-5 flex h-24 items-end gap-2 border-b border-slate-100 px-1">
                {[38, 62, 46, 78, 55, 88, 66, 48, 73, 58, 82, 50].map((height, index) => (
                  <span
                    key={index}
                    className={`flex-1 rounded-t-sm ${index % 3 === 0 ? "bg-emerald-300" : "bg-emerald-700"}`}
                    style={{ height: `${height}%` }}
                  />
                ))}
              </div>
              <div className="mt-3 flex justify-between text-[9px] text-slate-400">
                <span>Activity chart preview</span>
                <span>Sign in for your data</span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-bold text-slate-800">Workflow areas</p>
              <div className="mt-3 space-y-2.5">
                {[
                  { icon: MapPin, label: "Locations" },
                  { icon: Truck, label: "Shipments" },
                  { icon: ClipboardCheck, label: "Stock audits" },
                ].map(({ icon: Icon, label }) => (
                  <div key={label} className="flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-2">
                    <Icon size={14} className="text-emerald-700" />
                    <span className="text-[10px] font-medium text-slate-600">{label}</span>
                    <span aria-hidden="true" className="ml-auto h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  </div>
                ))}
              </div>
            </div>
          </div>

          <p className="text-center text-[10px] text-slate-400">
            Illustrative interface only · no customer or inventory data shown
          </p>
        </div>
      </div>
      <div aria-hidden="true" className="absolute -bottom-5 -left-5 hidden rounded-xl border border-emerald-100 bg-white p-3 shadow-lg sm:block">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-100 text-emerald-800"><Package size={14} /></span>
          One connected workspace
        </div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <main id="home" className="min-h-screen overflow-hidden bg-[#f7faf8] text-slate-800">
      <header className="sticky top-0 z-30 border-b border-emerald-950/5 bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <a href="#home" className="flex items-center gap-2.5" aria-label="SmartWMS home">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-800 text-lg font-bold text-amber-200 shadow-sm">S</span>
            <span>
              <span className="block text-base font-bold tracking-tight text-slate-900">SmartWMS</span>
              <span className="block text-[10px] font-medium uppercase tracking-[0.16em] text-slate-500">Warehouse Management</span>
            </span>
          </a>

          <nav aria-label="Main navigation" className="hidden items-center gap-8 md:flex">
            {navigation.map((item) => (
              <a key={item.href} href={item.href} className="text-sm font-medium text-slate-600 transition-colors hover:text-emerald-800">
                {item.label}
              </a>
            ))}
          </nav>

          <div className="hidden md:block">
            <Link href="/login" className="inline-flex min-h-10 items-center justify-center rounded-lg bg-emerald-800 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">
              Login
            </Link>
          </div>

          <button
            type="button"
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={menuOpen}
            aria-controls="mobile-navigation"
            onClick={() => setMenuOpen((open) => !open)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 md:hidden"
          >
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>

        <nav id="mobile-navigation" aria-label="Mobile navigation" hidden={!menuOpen} className="border-t border-slate-100 bg-white px-4 py-3 shadow-lg md:hidden">
            <div className="mx-auto flex max-w-7xl flex-col gap-1">
              {navigation.map((item) => (
                <a key={item.href} href={item.href} onClick={() => setMenuOpen(false)} className="rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-emerald-50 hover:text-emerald-800">
                  {item.label}
                </a>
              ))}
              <Link href="/login" onClick={() => setMenuOpen(false)} className="mt-1 inline-flex min-h-11 items-center justify-center rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white">
                Login
              </Link>
            </div>
        </nav>
      </header>

      <section className="relative isolate border-b border-emerald-950/5">
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_15%_20%,rgba(16,185,129,0.12),transparent_38%),linear-gradient(135deg,#f8fbf9_0%,#eef7f1_50%,#f7faf8_100%)]" />
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 sm:py-20 lg:grid-cols-[0.95fr_1.05fr] lg:gap-10 lg:px-8 lg:py-24">
          <div className="motion-safe:animate-[page-enter_500ms_ease-out_both]">
            <p className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-white/80 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.15em] text-emerald-800 shadow-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
              Warehouse operations, connected
            </p>
            <h1 className="mt-6 max-w-2xl text-4xl font-bold leading-[1.08] tracking-tight text-slate-950 sm:text-5xl lg:text-[3.55rem]">
              Smarter Warehouse Management <span className="text-emerald-800">Starts Here.</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-slate-600 sm:text-lg sm:leading-8">
              Manage inventory, warehouse operations, orders and stock movements from one powerful platform.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href="/login" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-emerald-800 px-6 text-sm font-semibold text-white shadow-lg shadow-emerald-900/15 transition hover:-translate-y-0.5 hover:bg-emerald-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">
                Get Started <ArrowRight size={17} />
              </Link>
              <Link href="/login" className="inline-flex min-h-12 items-center justify-center rounded-xl border border-slate-300 bg-white/80 px-6 text-sm font-semibold text-slate-700 transition hover:border-emerald-300 hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">
                Login
              </Link>
            </div>
            <p className="mt-5 text-xs text-slate-500">Already have access? Sign in to your SmartWMS workspace.</p>
          </div>

          <div className="motion-safe:animate-[page-enter_700ms_ease-out_both] lg:pl-2">
            <DashboardPreview />
          </div>
        </div>
      </section>

      <section id="features" className="scroll-mt-24 px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-800">One operational view</p>
            <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">Tools for the work happening on your floor</h2>
            <p className="mt-4 text-base leading-7 text-slate-600">Connect the core warehouse workflows your team uses to manage stock, orders and day-to-day operations.</p>
          </div>

          <div className="mt-11 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {features.map(({ icon: Icon, title, description }) => (
              <article key={title} className="group rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition duration-200 hover:-translate-y-1 hover:border-emerald-200 hover:shadow-lg hover:shadow-emerald-950/5 motion-reduce:transition-none">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800 transition-colors group-hover:bg-emerald-800 group-hover:text-white">
                  <Icon size={20} strokeWidth={1.8} />
                </span>
                <h3 className="mt-4 text-base font-bold text-slate-900">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="about" className="scroll-mt-24 border-y border-emerald-950/5 bg-white px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:items-center">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-800">About SmartWMS</p>
            <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">A clearer way to manage warehouse work.</h2>
          </div>
          <div className="max-w-3xl">
            <p className="text-base leading-7 text-slate-600">
              SmartWMS brings product, location, inventory and order workflows into a single workspace. Teams can follow stock changes, review operational reports and work through receiving, shipment, audit and replenishment tasks using the same system.
            </p>
            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              {[
                { icon: Boxes, label: "Inventory visibility" },
                { icon: ClipboardList, label: "Connected workflows" },
                { icon: BarChart3, label: "Operational reporting" },
              ].map(({ icon: Icon, label }) => (
                <div key={label} className="flex items-center gap-2.5 rounded-xl bg-emerald-50/70 px-3 py-3 text-sm font-semibold text-emerald-950">
                  <Icon size={17} className="shrink-0 text-emerald-800" />{label}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="px-4 py-16 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 rounded-3xl bg-emerald-950 px-6 py-9 text-white sm:px-10 sm:py-11 md:flex-row md:items-center">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-200">Bring your workflows together</p>
            <h2 className="mt-3 max-w-2xl text-2xl font-bold tracking-tight sm:text-3xl">Ready to get started with SmartWMS?</h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-emerald-100/75">Sign in to your workspace or follow the first-time setup option on the login page.</p>
          </div>
          <Link href="/login" className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-amber-300 px-5 text-sm font-bold text-emerald-950 transition hover:bg-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
            Continue to Login <ArrowRight size={17} />
          </Link>
        </div>
      </section>

      <footer id="contact" className="scroll-mt-24 border-t border-slate-200 bg-white px-4 py-9 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-800 font-bold text-amber-200">S</span>
            <div>
              <p className="text-sm font-bold text-slate-900">SmartWMS</p>
              <p className="text-xs text-slate-500">Warehouse Management</p>
            </div>
          </div>
          <p className="max-w-md text-sm leading-6 text-slate-500">Need access to a workspace? Sign in or contact your SmartWMS administrator.</p>
          <div className="flex items-center gap-5">
            <a href="#features" className="text-sm font-medium text-slate-600 hover:text-emerald-800">Features</a>
            <Link href="/login" className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-800 hover:text-emerald-950">Login <ArrowRight size={14} /></Link>
          </div>
        </div>
        <div className="mx-auto mt-7 max-w-7xl border-t border-slate-100 pt-5 text-xs text-slate-400">
          © {new Date().getFullYear()} SmartWMS. Warehouse operations workspace.
        </div>
      </footer>
    </main>
  );
}
