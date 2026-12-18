import { NextResponse } from "next/server";
import { sendColdSnapAlertSNS } from "@/lib/aws-services";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { city?: string; message?: string };
    const city = body.city || "New Delhi";
    const message =
      body.message ||
      `FrostGuard Cold-Snap Alert for ${city}: Night temperatures dropping tonight. Shift heating to eco-schedule to save up to 25%.`;

    const result = await sendColdSnapAlertSNS({ city, message });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("alert error:", error);
    return NextResponse.json({ error: "Failed to send alert" }, { status: 500 });
  }
}
