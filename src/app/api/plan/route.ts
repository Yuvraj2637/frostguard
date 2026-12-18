import { NextResponse } from "next/server";
import { SAMPLE_BILLS } from "@/lib/frostguard-engine";
import { generatePlanWithBedrock } from "@/lib/aws-services";
import { fetchSevenDayWeather } from "@/lib/weather";
import type { BillAnalysis } from "@/lib/types";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      city?: string;
      homeSizeSqFt?: number;
      heaterType?: string;
      currentSetpointC?: number;
      bill?: BillAnalysis;
    };

    const city = (body.city || "New Delhi").trim();
    const homeSizeSqFt = Math.max(250, Math.min(8000, Number(body.homeSizeSqFt || 1100)));
    const heaterType = body.heaterType || "Oil-Filled Radiator";
    const currentSetpointC = Math.max(18, Math.min(28, Number(body.currentSetpointC || 23)));

    const bill: BillAnalysis = body.bill || {
      ...SAMPLE_BILLS.delhi_winter,
      id: `bill_${Date.now()}`,
      mode: "local-fallback",
    };

    const wx = await fetchSevenDayWeather(city);

    const plan = await generatePlanWithBedrock({
      city: wx.resolvedCity,
      homeSizeSqFt,
      heaterType,
      currentSetpointC,
      bill,
      weather: wx.days,
    });

    return NextResponse.json({ plan, weatherSource: wx.source });
  } catch (error) {
    console.error("plan error:", error);
    return NextResponse.json(
      { error: "Failed to generate heating plan" },
      { status: 500 }
    );
  }
}
