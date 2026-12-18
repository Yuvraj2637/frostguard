import type { BillAnalysis, HeatingPlan, RoomSchedule, WeatherDay } from "./types";

export const SAMPLE_BILLS: Record<string, Omit<BillAnalysis, "id" | "mode">> = {
  delhi_winter: {
    fileName: "BSES_Rajdhani_Dec_Winter_Bill.pdf",
    provider: "BSES Rajdhani Power Ltd",
    billingPeriod: "Nov 15 – Dec 15, 2026",
    totalKwh: 680,
    heatingKwh: 310,
    tariffPerKwh: 8.5,
    currency: "INR",
    totalCost: 5780,
    heatingCost: 2635,
    peakHoursNote: "Peak tariff & heater load concentrated 7:00 PM – 11:30 PM & 6:00 AM – 8:30 AM",
  },
  himachal_frost: {
    fileName: "HPSEBL_Shimla_ColdWave_Bill.pdf",
    provider: "HPSEBL Himachal Utility",
    billingPeriod: "Nov 10 – Dec 10, 2026",
    totalKwh: 940,
    heatingKwh: 560,
    tariffPerKwh: 6.2,
    currency: "INR",
    totalCost: 5828,
    heatingCost: 3472,
    peakHoursNote: "Continuous oil-filled radiator usage overnight drives 60% of winter bill",
  },
  global_apartment: {
    fileName: "ConEd_Winter_Electric_Statement.pdf",
    provider: "Con Edison Residential",
    billingPeriod: "Nov 18 – Dec 18, 2026",
    totalKwh: 890,
    heatingKwh: 470,
    tariffPerKwh: 0.24,
    currency: "USD",
    totalCost: 213.6,
    heatingCost: 112.8,
    peakHoursNote: "Baseboard electric heating spikes during 5:00 PM – 10:00 PM evening window",
  },
};

export function parseBillTextToAnalysis(
  rawText: string,
  fileName: string,
  mode: BillAnalysis["mode"],
  s3Key?: string
): BillAnalysis {
  const kwhMatch = rawText.match(/(\d{2,5}(?:\.\d+)?)\s*(?:kwh|units)/i);
  const costMatch = rawText.match(/(?:₹|rs\.?|inr|\$)\s*(\d{2,6}(?:,\d{3})*(?:\.\d+)?)/i);
  const isUsd = /\$|usd/i.test(rawText);

  const totalKwh = kwhMatch ? Math.max(80, Math.round(parseFloat(kwhMatch[1]))) : 640;
  const currency: "INR" | "USD" = isUsd ? "USD" : "INR";
  const defaultTariff = currency === "USD" ? 0.22 : 8.0;
  const parsedCost = costMatch
    ? parseFloat(costMatch[1].replace(/,/g, ""))
    : Math.round(totalKwh * defaultTariff);

  const tariffPerKwh = Number((parsedCost / totalKwh).toFixed(2));
  const heatingKwh = Math.round(totalKwh * 0.46);
  const heatingCost = Number((heatingKwh * tariffPerKwh).toFixed(2));

  return {
    id: `bill_${Date.now()}`,
    fileName,
    provider: rawText.match(/(?:BSES|Tata Power|HPSEBL|UPPCL|MSEDCL|Con Edison|PG&E)/i)?.[0] || "Residential Utility Provider",
    billingPeriod: "Current Winter Cycle",
    totalKwh,
    heatingKwh,
    tariffPerKwh,
    currency,
    totalCost: Number(parsedCost.toFixed(2)),
    heatingCost,
    peakHoursNote: "Evening heating surge detected between 7:00 PM – 11:00 PM",
    s3Key,
    mode,
  };
}

export function computeLocalHeatingPlan(params: {
  city: string;
  homeSizeSqFt: number;
  heaterType: string;
  currentSetpointC: number;
  bill: BillAnalysis;
  weather: WeatherDay[];
}): Omit<HeatingPlan, "id" | "createdAt" | "awsTrace"> {
  const { city, homeSizeSqFt, heaterType, currentSetpointC, bill, weather } = params;

  const avgMinTemp =
    weather.reduce((acc, d) => acc + d.minTempC, 0) / Math.max(1, weather.length);
  const coldestDay = weather.reduce((min, d) => (d.minTempC < min.minTempC ? d : min), weather[0]);

  const recommendedSetpointC = Math.max(18, Math.min(21, currentSetpointC - 2));
  const deltaC = Math.max(1, currentSetpointC - recommendedSetpointC);

  // ~7% heating energy saved per °C setback + 8% from scheduling/zoning
  const heaterFactor = heaterType.toLowerCase().includes("heat pump") ? 0.14 : 0.18;
  const rawSavingsPct = Math.min(34, Math.round(deltaC * 7 + heaterFactor * 45));
  const estimatedMonthlySavings = Number(
    ((bill.heatingCost * rawSavingsPct) / 100).toFixed(bill.currency === "USD" ? 2 : 0)
  );
  const kwhSaved = Math.round((bill.heatingKwh * rawSavingsPct) / 100);
  const co2SavedKg = Math.round(kwhSaved * 0.71);

  const scale = Math.max(0.7, homeSizeSqFt / 1100);

  const roomSchedules: RoomSchedule[] = [
    {
      room: "Living Room",
      targetTempC: recommendedSetpointC,
      activeHours: "6:30 PM – 10:30 PM",
      ecoTip: "Close thermal curtains at sunset to trap daytime solar warmth.",
      estimatedDailyKwh: Number((3.6 * scale).toFixed(1)),
    },
    {
      room: "Master Bedroom",
      targetTempC: Math.max(17, recommendedSetpointC - 1),
      activeHours: "9:30 PM – 11:30 PM (Pre-warm) & 6:00 AM – 7:30 AM",
      ecoTip: "Pre-warm bed 45 min before sleep, then drop thermostat by 2°C overnight.",
      estimatedDailyKwh: Number((2.4 * scale).toFixed(1)),
    },
    {
      room: "Study / Home Office",
      targetTempC: recommendedSetpointC,
      activeHours: "9:00 AM – 5:30 PM",
      ecoTip: "Keep door shut and use localized radiant/zone heating instead of whole-home heat.",
      estimatedDailyKwh: Number((2.1 * scale).toFixed(1)),
    },
    {
      room: "Hallway & Spare Rooms",
      targetTempC: 15,
      activeHours: "Eco / Standby only",
      ecoTip: "Seal under-door drafts with weatherstripping to stop cold air infiltration.",
      estimatedDailyKwh: Number((0.6 * scale).toFixed(1)),
    },
  ];

  const coldSnapTriggered = coldestDay.minTempC <= 6;

  return {
    city,
    homeSizeSqFt,
    heaterType,
    currentSetpointC,
    recommendedSetpointC,
    estimatedMonthlySavings,
    savingsPercent: rawSavingsPct,
    currency: bill.currency,
    co2SavedKg,
    summary: `For ${city} (7-day avg night low ${avgMinTemp.toFixed(
      1
    )}°C), lowering your ${heaterType} setpoint from ${currentSetpointC}°C to ${recommendedSetpointC}°C with room zoning cuts heating waste by ${rawSavingsPct}% (~${kwhSaved} kWh/mo saved).`,
    weather,
    roomSchedules,
    quickWins: [
      `Lower thermostat from ${currentSetpointC}°C to ${recommendedSetpointC}°C during sleep & away hours.`,
      `Pre-heat rooms 30 min before peak evening tariff hours (${bill.peakHoursNote}).`,
      `Apply foam weatherstripping on north-facing windows before ${coldestDay.date} (${coldestDay.minTempC}°C low).`,
      `Clean ${heaterType} intake filters/vents to improve heat transfer efficiency by 5–8%.`,
    ],
    coldSnapAlert: {
      triggered: coldSnapTriggered,
      message: coldSnapTriggered
        ? `Cold-Snap Warning: ${city} drops to ${coldestDay.minTempC}°C on ${coldestDay.date}. Pre-warm living zones before 6 PM and check pipe/window insulation.`
        : `Mild Cold Outlook: Lowest forecast temp in ${city} is ${coldestDay.minTempC}°C on ${coldestDay.date}. Standard eco schedule active.`,
    },
  };
}
