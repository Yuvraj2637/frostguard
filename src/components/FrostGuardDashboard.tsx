"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Snowflake,
  Upload,
  Bell,
  Check,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import type {
  AwsServiceState,
  BillAnalysis,
  HeatingPlan,
  SavedProfile,
} from "@/lib/types";

function formatMoney(amount: number, currency: "INR" | "USD"): string {
  return currency === "USD"
    ? `$${amount.toFixed(2)}`
    : `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

function formatShortDate(iso: string): string {
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  const months = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
  const m = parseInt(parts[1], 10) - 1;
  const d = parseInt(parts[2], 10);
  return `${months[m] || parts[1]} ${d}`;
}

export default function FrostGuardDashboard() {
  const [services, setServices] = useState<AwsServiceState[]>([]);
  const [showAwsDrawer, setShowAwsDrawer] = useState(false);

  const [bill, setBill] = useState<BillAnalysis | null>(null);
  const [activeSample, setActiveSample] = useState<string>("delhi_winter");
  const [billLoading, setBillLoading] = useState(false);
  const [billError, setBillError] = useState<string | null>(null);

  const [city, setCity] = useState("New Delhi");
  const [homeSizeSqFt, setHomeSizeSqFt] = useState(1150);
  const [heaterType, setHeaterType] = useState("Oil-Filled Radiator");
  const [currentSetpointC, setCurrentSetpointC] = useState(24);

  const [plan, setPlan] = useState<HeatingPlan | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [weatherSource, setWeatherSource] = useState<string>("open-meteo");

  const [simSetbackC, setSimSetbackC] = useState(2);
  const [simPeakHoursCut, setSimPeakHoursCut] = useState(2);

  const [alertStatus, setAlertStatus] = useState<string | null>(null);
  const [alertLoading, setAlertLoading] = useState(false);

  const [profiles, setProfiles] = useState<SavedProfile[]>([]);

  async function refreshStatusAndProfiles() {
    try {
      const [statusRes, profilesRes] = await Promise.all([
        fetch("/api/status"),
        fetch("/api/profiles"),
      ]);
      if (statusRes.ok) {
        const data = (await statusRes.json()) as { services: AwsServiceState[] };
        setServices(data.services || []);
      }
      if (profilesRes.ok) {
        const data = (await profilesRes.json()) as { profiles: SavedProfile[] };
        setProfiles(data.profiles || []);
      }
    } catch {
      // Ignore transient initial fetch errors
    }
  }

  async function loadSampleBill(sampleKey: string, autoGeneratePlan = false) {
    setActiveSample(sampleKey);
    const sampleCityMap: Record<string, string> = {
      delhi_winter: "New Delhi",
      himachal_frost: "Shimla",
      global_apartment: "New York",
    };
    const nextCity = sampleCityMap[sampleKey] || city;
    if (sampleCityMap[sampleKey]) {
      setCity(nextCity);
    }

    setBillLoading(true);
    setBillError(null);
    try {
      const res = await fetch("/api/analyze-bill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sampleKey }),
      });
      const data = (await res.json()) as { bill?: BillAnalysis; error?: string };
      if (!res.ok || !data.bill) throw new Error(data.error || "Failed to load bill");
      setBill(data.bill);
      if (autoGeneratePlan) {
        await generatePlan(data.bill, nextCity);
      }
    } catch (e) {
      setBillError(e instanceof Error ? e.message : "Error analyzing bill");
    } finally {
      setBillLoading(false);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setActiveSample("custom");
    setBillLoading(true);
    setBillError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/analyze-bill", {
        method: "POST",
        body: form,
      });
      const data = (await res.json()) as { bill?: BillAnalysis; error?: string };
      if (!res.ok || !data.bill) throw new Error(data.error || "Upload failed");
      setBill(data.bill);
      await generatePlan(data.bill);
    } catch (err) {
      setBillError(err instanceof Error ? err.message : "Failed to parse uploaded bill");
    } finally {
      setBillLoading(false);
    }
  }

  async function generatePlan(overrideBill?: BillAnalysis, overrideCity?: string) {
    setPlanLoading(true);
    setAlertStatus(null);
    try {
      const res = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          city: overrideCity ?? city,
          homeSizeSqFt,
          heaterType,
          currentSetpointC,
          bill: overrideBill || bill,
        }),
      });
      const data = (await res.json()) as {
        plan?: HeatingPlan;
        weatherSource?: string;
      };
      if (data.plan) {
        setPlan(data.plan);
        setWeatherSource(data.weatherSource || "open-meteo");
        await refreshStatusAndProfiles();
      }
    } finally {
      setPlanLoading(false);
    }
  }

  function exportPlan() {
    if (!plan) return;
    const lines = [
      `FrostGuard Winter Heating Plan — ${plan.city}`,
      `Generated: ${new Date(plan.createdAt).toLocaleString()}`,
      `Home: ${plan.homeSizeSqFt} sq ft · ${plan.heaterType}`,
      `Thermostat: ${plan.currentSetpointC}°C -> ${plan.recommendedSetpointC}°C`,
      `Projected Savings: ${formatMoney(plan.estimatedMonthlySavings, plan.currency)}/mo (-${plan.savingsPercent}%)`,
      `CO2 Avoided: ${plan.co2SavedKg} kg/mo`,
      "",
      "Summary:",
      plan.summary,
      "",
      "Room-by-Room Schedule:",
      ...plan.roomSchedules.map(
        (r) => `- ${r.room}: ${r.targetTempC}°C (${r.activeHours}) · ${r.estimatedDailyKwh} kWh/d — ${r.ecoTip}`
      ),
      "",
      "Recommended Actions:",
      ...plan.quickWins.map((t) => `- ${t}`),
      "",
      `Cold-Snap Alert: ${plan.coldSnapAlert.message}`,
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `frostguard-plan-${plan.city.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function triggerColdSnapAlert() {
    if (!plan) return;
    setAlertLoading(true);
    try {
      const res = await fetch("/api/alert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          city: plan.city,
          message: plan.coldSnapAlert.message,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        mode?: string;
        messageId?: string;
      };
      if (data.ok) {
        setAlertStatus(
          data.mode === "aws-live"
            ? `Sent via Amazon SNS · ${data.messageId}`
            : `Preview dispatched · ${data.messageId}`
        );
      }
    } finally {
      setAlertLoading(false);
    }
  }

  useEffect(() => {
    refreshStatusAndProfiles();
    loadSampleBill("delhi_winter", true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const simResult = useMemo(() => {
    const baseHeatingCost = bill?.heatingCost ?? 2635;
    const currency = bill?.currency ?? "INR";
    const pctSaved = Math.min(42, simSetbackC * 7 + simPeakHoursCut * 4);
    const savedAmount = (baseHeatingCost * pctSaved) / 100;
    const newHeatingCost = Math.max(0, baseHeatingCost - savedAmount);
    return {
      baseHeatingCost,
      newHeatingCost,
      savedAmount,
      pctSaved,
      currency,
    };
  }, [bill, simSetbackC, simPeakHoursCut]);

  // Compute daily baseline vs FrostGuard kWh for the 7-day chart
  const chartDays = useMemo(() => {
    if (!plan) return [];
    const baseDaily = (bill?.heatingKwh ?? 310) / 30;
    const savingsRatio = 1 - simResult.pctSaved / 100;
    return plan.weather.map((d) => {
      const demandMultiplier =
        d.heatingDemand === "Severe"
          ? 1.35
          : d.heatingDemand === "High"
          ? 1.15
          : d.heatingDemand === "Moderate"
          ? 0.92
          : 0.72;
      const baselineKwh = Number((baseDaily * demandMultiplier).toFixed(1));
      const optimizedKwh = Number((baselineKwh * savingsRatio).toFixed(1));
      return {
        ...d,
        baselineKwh,
        optimizedKwh,
      };
    });
  }, [plan, bill, simResult.pctSaved]);

  const maxChartKwh = useMemo(() => {
    if (!chartDays.length) return 20;
    return Math.max(...chartDays.map((d) => d.baselineKwh), 10);
  }, [chartDays]);

  const liveAwsCount = services.filter((s) => s.mode === "aws-live").length;

  return (
    <div className="min-h-screen flex flex-col bg-[#141415] text-[#ededed]">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 h-14 border-b border-white/[0.08] bg-[#0f0f10]/95 backdrop-blur-sm">
        <div className="mx-auto max-w-[1440px] h-full px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Snowflake className="w-4 h-4 text-[#38bdf8]" strokeWidth={1.5} />
            <span className="text-[16px] font-medium tracking-tight text-[#ededed]">
              FrostGuard
            </span>
            <span className="hidden sm:inline text-[13px] text-[#85858b]">
              Winter heating &amp; energy console
            </span>
          </div>

          <button
            onClick={() => setShowAwsDrawer((v) => !v)}
            className="h-9 px-3 rounded-lg border border-white/[0.08] bg-[#19191b] hover:bg-[#232325] text-[13px] text-[#a1a1a6] flex items-center gap-2 transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                liveAwsCount > 0 ? "bg-[#4cc38a]" : "bg-[#38bdf8]"
              }`}
            />
            <span className="text-[#ededed] font-medium">
              {liveAwsCount > 0 ? `AWS live (${liveAwsCount}/5)` : "AWS local engine"}
            </span>
            {showAwsDrawer ? (
              <ChevronUp className="w-4 h-4 text-[#85858b]" strokeWidth={1.5} />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#85858b]" strokeWidth={1.5} />
            )}
          </button>
        </div>
      </header>

      {/* Expandable AWS Service Status */}
      {showAwsDrawer && (
        <div className="border-b border-white/[0.08] bg-[#0f0f10]">
          <div className="mx-auto max-w-[1440px] px-6 py-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {services.map((svc) => (
              <div
                key={svc.service}
                className="rounded-lg border border-white/[0.08] bg-[#19191b] p-3"
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-[13px] font-medium text-[#ededed]">
                    {svc.service}
                  </span>
                  <span className="font-mono text-[11px] text-[#85858b]">
                    {svc.mode === "aws-live" ? "Live" : "Local"}
                  </span>
                </div>
                <p className="text-[12px] text-[#85858b] leading-snug">{svc.detail}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Console */}
      <main className="mx-auto max-w-[1440px] w-full px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Control Rail */}
        <aside className="lg:col-span-4 xl:col-span-3 space-y-6">
          {/* Utility Bill Input */}
          <section className="rounded-xl border border-white/[0.08] bg-[#19191b] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-medium text-[#ededed]">
                Utility bill
              </h2>
              <span className="font-mono text-[12px] text-[#85858b]">
                S3 · Textract
              </span>
            </div>

            <label className="block rounded-lg border border-dashed border-white/[0.12] hover:border-white/[0.24] bg-[#141415] p-4 text-center cursor-pointer transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]">
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.txt,.csv"
                onChange={handleFileUpload}
                className="hidden"
              />
              <div className="flex items-center justify-center gap-2 text-[13px] font-medium text-[#ededed]">
                <Upload className="w-4 h-4 text-[#85858b]" strokeWidth={1.5} />
                <span>{billLoading ? "Analyzing bill" : "Upload bill file"}</span>
              </div>
              <p className="text-[12px] text-[#85858b] mt-1">
                PDF, PNG, JPG, or TXT statement
              </p>
            </label>

            <div className="space-y-2">
              <p className="text-[12px] text-[#85858b]">Sample statements</p>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { key: "delhi_winter", label: "Delhi" },
                  { key: "himachal_frost", label: "Shimla" },
                  { key: "global_apartment", label: "New York" },
                ].map((item) => {
                  const isActive = activeSample === item.key;
                  return (
                    <button
                      key={item.key}
                      onClick={() => loadSampleBill(item.key, true)}
                      className={`h-8 rounded-lg text-[12px] font-medium border transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
                        isActive
                          ? "bg-[#232325] text-[#ededed] border-white/[0.18]"
                          : "bg-[#141415] text-[#a1a1a6] border-white/[0.08] hover:text-[#ededed]"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {billError && (
              <p className="text-[12px] text-[#e5484d]">{billError}</p>
            )}

            {bill && (
              <div className="rounded-lg border border-white/[0.08] bg-[#141415] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-[#ededed] truncate">
                    {bill.provider}
                  </span>
                  <span className="font-mono text-[11px] text-[#85858b] shrink-0">
                    {bill.mode === "aws-live" ? "Textract" : "Local"}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1 border-t border-white/[0.06]">
                  <div>
                    <p className="text-[12px] text-[#85858b]">Total usage</p>
                    <p className="text-[14px] font-medium tabular-nums text-[#ededed] mt-0.5">
                      {bill.totalKwh} kWh
                    </p>
                  </div>
                  <div>
                    <p className="text-[12px] text-[#85858b]">Heating share</p>
                    <p className="text-[14px] font-medium tabular-nums text-[#ededed] mt-0.5">
                      {bill.heatingKwh} kWh
                    </p>
                  </div>
                  <div>
                    <p className="text-[12px] text-[#85858b]">Total bill</p>
                    <p className="text-[14px] font-medium tabular-nums text-[#ededed] mt-0.5">
                      {formatMoney(bill.totalCost, bill.currency)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[12px] text-[#85858b]">Heating spend</p>
                    <p className="text-[14px] font-medium tabular-nums text-[#38bdf8] mt-0.5">
                      {formatMoney(bill.heatingCost, bill.currency)}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Home Profile */}
          <section className="rounded-xl border border-white/[0.08] bg-[#19191b] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-medium text-[#ededed]">
                Home profile
              </h2>
              <span className="font-mono text-[12px] text-[#85858b]">
                Bedrock
              </span>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[12px] text-[#a1a1a6] mb-1.5">
                  City
                </label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="New Delhi"
                  className="w-full h-9 rounded-lg border border-white/[0.08] bg-[#232325] px-3 text-[13px] text-[#ededed] focus:outline-none focus:border-[#38bdf8]"
                />
              </div>

              <div>
                <div className="flex justify-between text-[12px] mb-1.5">
                  <span className="text-[#a1a1a6]">Floor area</span>
                  <span className="font-mono tabular-nums text-[#ededed]">
                    {homeSizeSqFt} sq ft
                  </span>
                </div>
                <input
                  type="range"
                  min={400}
                  max={3500}
                  step={50}
                  value={homeSizeSqFt}
                  onChange={(e) => setHomeSizeSqFt(Number(e.target.value))}
                  className="w-full accent-[#38bdf8] cursor-pointer"
                />
              </div>

              <div>
                <label className="block text-[12px] text-[#a1a1a6] mb-1.5">
                  Heating system
                </label>
                <select
                  value={heaterType}
                  onChange={(e) => setHeaterType(e.target.value)}
                  className="w-full h-9 rounded-lg border border-white/[0.08] bg-[#232325] px-3 text-[13px] text-[#ededed] focus:outline-none focus:border-[#38bdf8]"
                >
                  <option>Oil-Filled Radiator</option>
                  <option>Heat Pump / Inverter AC</option>
                  <option>Electric Fan / Coil Heater</option>
                  <option>Central Electric Furnace</option>
                </select>
              </div>

              <div>
                <div className="flex justify-between text-[12px] mb-1.5">
                  <span className="text-[#a1a1a6]">Current thermostat</span>
                  <span className="font-mono tabular-nums text-[#ededed]">
                    {currentSetpointC}°C
                  </span>
                </div>
                <input
                  type="range"
                  min={18}
                  max={28}
                  step={1}
                  value={currentSetpointC}
                  onChange={(e) => setCurrentSetpointC(Number(e.target.value))}
                  className="w-full accent-[#38bdf8] cursor-pointer"
                />
              </div>
            </div>

            <button
              onClick={() => generatePlan()}
              disabled={planLoading}
              className="w-full h-9 rounded-lg bg-[#ededed] hover:bg-white disabled:opacity-60 text-[#141415] font-medium text-[13px] transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer active:scale-[0.98]"
            >
              {planLoading ? "Updating plan" : "Update heating plan"}
            </button>
          </section>
        </aside>

        {/* Right Main Workspace */}
        <div className="lg:col-span-8 xl:col-span-9 space-y-6">
          {/* Row 1: 4 Compact Stat Cards (numbers only) */}
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="rounded-xl border border-white/[0.08] bg-[#19191b] p-5">
              <p className="text-[12px] text-[#85858b]">Projected savings</p>
              <p className="text-[28px] leading-none font-medium tabular-nums text-[#4cc38a] mt-3">
                {plan ? formatMoney(plan.estimatedMonthlySavings, plan.currency) : "—"}
              </p>
              <p className="text-[12px] text-[#a1a1a6] mt-2">
                {plan ? `-${plan.savingsPercent}% vs baseline` : "Awaiting plan"}
              </p>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#19191b] p-5">
              <p className="text-[12px] text-[#85858b]">Target setpoint</p>
              <p className="text-[28px] leading-none font-medium tabular-nums text-[#ededed] mt-3">
                {plan ? `${plan.recommendedSetpointC}°C` : "—"}
              </p>
              <p className="text-[12px] text-[#a1a1a6] mt-2">
                {plan ? `Down from ${plan.currentSetpointC}°C` : "Recommended"}
              </p>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#19191b] p-5">
              <p className="text-[12px] text-[#85858b]">Heating load cut</p>
              <p className="text-[28px] leading-none font-medium tabular-nums text-[#38bdf8] mt-3">
                {plan ? `${plan.savingsPercent}%` : "—"}
              </p>
              <p className="text-[12px] text-[#a1a1a6] mt-2">
                {plan ? `${plan.heaterType}` : "Monthly share"}
              </p>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#19191b] p-5">
              <p className="text-[12px] text-[#85858b]">CO₂ avoided</p>
              <p className="text-[28px] leading-none font-medium tabular-nums text-[#ededed] mt-3">
                {plan ? `${plan.co2SavedKg} kg` : "—"}
              </p>
              <p className="text-[12px] text-[#a1a1a6] mt-2">
                Per winter month
              </p>
            </div>
          </section>

          {/* Row 2: Main 7-Day Chart (2/3) + Simulator & Alert (1/3) */}
          <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* Main Chart */}
            <div className="xl:col-span-8 rounded-xl border border-white/[0.08] bg-[#19191b] p-6 flex flex-col justify-between">
              <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
                <div>
                  <h2 className="text-[15px] font-medium text-[#ededed]">
                    7-day heating load &amp; forecast
                  </h2>
                  <p className="text-[13px] text-[#85858b] mt-1">
                    {plan ? plan.city : city} ·{" "}
                    {weatherSource === "open-meteo" ? "Open-Meteo live" : "Regional model"}
                  </p>
                </div>
                <div className="flex items-center gap-4 text-[12px] text-[#a1a1a6]">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#3a3a3f]" />
                    Baseline kWh
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#38bdf8]" />
                    FrostGuard kWh
                  </span>
                </div>
              </div>

              {/* Bar Chart on Muted Grid */}
              <div className="relative h-56 flex items-end justify-between gap-3 pt-6 pb-2 border-b border-white/[0.08]">
                {/* Horizontal grid lines */}
                <div className="pointer-events-none absolute inset-x-0 top-6 bottom-2 flex flex-col justify-between">
                  <div className="border-t border-white/[0.05]" />
                  <div className="border-t border-white/[0.05]" />
                  <div className="border-t border-white/[0.05]" />
                </div>

                {chartDays.map((day) => {
                  const baseH = Math.max(12, Math.round((day.baselineKwh / maxChartKwh) * 160));
                  const optH = Math.max(8, Math.round((day.optimizedKwh / maxChartKwh) * 160));
                  return (
                    <div
                      key={day.date}
                      className="relative z-10 flex-1 flex flex-col items-center gap-2"
                    >
                      <span className="font-mono text-[11px] tabular-nums text-[#a1a1a6]">
                        {day.minTempC}°/{day.maxTempC}°
                      </span>
                      <div className="w-full flex items-end justify-center gap-1.5 h-40">
                        <div
                          title={`Baseline: ${day.baselineKwh} kWh`}
                          className="w-3 sm:w-4 rounded-t bg-[#3a3a3f] transition-[transform,opacity] duration-150"
                          style={{ height: `${baseH}px` }}
                        />
                        <div
                          title={`FrostGuard: ${day.optimizedKwh} kWh`}
                          className="w-3 sm:w-4 rounded-t bg-[#38bdf8] transition-[transform,opacity] duration-150"
                          style={{ height: `${optH}px` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* X-Axis Mono Labels */}
              <div className="grid grid-cols-7 gap-3 pt-2.5 text-center">
                {chartDays.map((day) => (
                  <div key={day.date}>
                    <p className="font-mono text-[11px] text-[#85858b]">
                      {formatShortDate(day.date)}
                    </p>
                    <p className="text-[11px] text-[#a1a1a6] truncate mt-0.5">
                      {day.heatingDemand}
                    </p>
                  </div>
                ))}
              </div>

              {plan && (
                <p className="text-[13px] text-[#a1a1a6] leading-relaxed mt-5 pt-4 border-t border-white/[0.08]">
                  {plan.summary}
                </p>
              )}
            </div>

            {/* Simulator + Cold-Snap Alert */}
            <div className="xl:col-span-4 rounded-xl border border-white/[0.08] bg-[#19191b] p-6 flex flex-col justify-between space-y-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-[15px] font-medium text-[#ededed]">
                    Savings simulator
                  </h2>
                  <span className="font-mono text-[12px] tabular-nums text-[#4cc38a]">
                    -{simResult.pctSaved}%
                  </span>
                </div>

                <div className="space-y-3">
                  <div>
                    <div className="flex justify-between text-[12px] mb-1.5">
                      <span className="text-[#a1a1a6]">Thermostat setback</span>
                      <span className="font-mono tabular-nums text-[#ededed]">
                        -{simSetbackC}°C
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={5}
                      step={1}
                      value={simSetbackC}
                      onChange={(e) => setSimSetbackC(Number(e.target.value))}
                      className="w-full accent-[#38bdf8] cursor-pointer"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[12px] mb-1.5">
                      <span className="text-[#a1a1a6]">Peak-hour cut</span>
                      <span className="font-mono tabular-nums text-[#ededed]">
                        -{simPeakHoursCut} hrs/day
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={4}
                      step={0.5}
                      value={simPeakHoursCut}
                      onChange={(e) => setSimPeakHoursCut(Number(e.target.value))}
                      className="w-full accent-[#38bdf8] cursor-pointer"
                    />
                  </div>
                </div>

                <div className="rounded-lg border border-white/[0.08] bg-[#141415] p-3.5 space-y-2 text-[13px]">
                  <div className="flex justify-between">
                    <span className="text-[#85858b]">Baseline heating</span>
                    <span className="font-mono tabular-nums text-[#a1a1a6]">
                      {formatMoney(simResult.baseHeatingCost, simResult.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#85858b]">FrostGuard target</span>
                    <span className="font-mono tabular-nums text-[#ededed]">
                      {formatMoney(simResult.newHeatingCost, simResult.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-white/[0.06]">
                    <span className="text-[#ededed] font-medium">Monthly saved</span>
                    <span className="font-mono tabular-nums text-[#4cc38a] font-medium">
                      {formatMoney(simResult.savedAmount, simResult.currency)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Cold-Snap Alert */}
              {plan && (
                <div className="pt-4 border-t border-white/[0.08] space-y-3">
                  <div className="flex items-start gap-2.5 text-[12px] text-[#a1a1a6] leading-relaxed">
                    <Bell className="w-4 h-4 text-[#85858b] shrink-0 mt-0.5" strokeWidth={1.5} />
                    <span>{plan.coldSnapAlert.message}</span>
                  </div>

                  <button
                    onClick={triggerColdSnapAlert}
                    disabled={alertLoading}
                    className="w-full h-9 rounded-lg border border-white/[0.12] bg-[#232325] hover:bg-[#2c2c2f] text-[#ededed] text-[13px] font-medium transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer active:scale-[0.98]"
                  >
                    {alertLoading ? "Dispatching alert" : "Send SNS cold-snap alert"}
                  </button>

                  {alertStatus && (
                    <p className="text-[12px] text-[#4cc38a] flex items-center gap-2">
                      <Check className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                      <span>{alertStatus}</span>
                    </p>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Row 3: Room Schedule Table + Quick Wins & Saved Plans */}
          {plan && (
            <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
              {/* Room-by-Room Schedule */}
              <div className="xl:col-span-7 rounded-xl border border-white/[0.08] bg-[#19191b] p-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-[15px] font-medium text-[#ededed]">
                    Room-by-room schedule
                  </h2>
                  <button
                    onClick={exportPlan}
                    className="h-8 px-3 rounded-lg border border-white/[0.12] bg-[#232325] hover:bg-[#2c2c2f] text-[12px] font-medium text-[#ededed] transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
                  >
                    Export plan
                  </button>
                </div>
                <div className="divide-y divide-white/[0.06]">
                  {plan.roomSchedules.map((r) => (
                    <div
                      key={r.room}
                      className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#38bdf8] shrink-0" />
                          <span className="text-[13px] font-medium text-[#ededed]">
                            {r.room}
                          </span>
                          <span className="text-[12px] text-[#85858b]">
                            · {r.activeHours}
                          </span>
                        </div>
                        <p className="text-[12px] text-[#85858b] mt-1 pl-3.5">
                          {r.ecoTip}
                        </p>
                      </div>
                      <div className="flex items-center gap-4 pl-3.5 sm:pl-0 shrink-0 font-mono text-[12px] tabular-nums">
                        <span className="text-[#ededed]">{r.targetTempC}°C</span>
                        <span className="text-[#85858b] w-20 text-right">
                          {r.estimatedDailyKwh} kWh/d
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Quick Wins & Recent Plans */}
              <div className="xl:col-span-5 rounded-xl border border-white/[0.08] bg-[#19191b] p-6 flex flex-col justify-between space-y-5">
                <div>
                  <h2 className="text-[15px] font-medium text-[#ededed] mb-4">
                    Recommended actions
                  </h2>
                  <ul className="space-y-2.5">
                    {plan.quickWins.map((tip, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2.5 text-[13px] text-[#a1a1a6] leading-snug"
                      >
                        <Check
                          className="w-4 h-4 text-[#85858b] shrink-0 mt-0.5"
                          strokeWidth={1.5}
                        />
                        <span>{tip}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pt-4 border-t border-white/[0.08]">
                  <div className="flex items-center justify-between mb-2.5">
                    <span className="text-[13px] font-medium text-[#ededed]">
                      Recent plans
                    </span>
                    <span className="font-mono text-[12px] text-[#85858b] tabular-nums">
                      {profiles.length} saved
                    </span>
                  </div>
                  <div className="space-y-1.5 max-h-32 overflow-y-auto">
                    {profiles.slice(0, 4).map((p) => (
                      <div
                        key={p.id}
                        className="h-9 px-3 rounded-lg bg-[#141415] border border-white/[0.06] flex items-center justify-between text-[12px]"
                      >
                        <span className="truncate text-[#a1a1a6]">
                          {p.city} · {p.heaterType}
                        </span>
                        <span className="font-mono tabular-nums text-[#4cc38a] shrink-0 ml-3">
                          -{p.savingsPercent}% ({formatMoney(p.estimatedMonthlySavings, p.currency)})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
