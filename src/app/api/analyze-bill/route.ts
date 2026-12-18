import { NextResponse } from "next/server";
import { SAMPLE_BILLS } from "@/lib/frostguard-engine";
import { extractBillWithTextract, uploadBillToS3 } from "@/lib/aws-services";

export async function POST(request: Request) {
  try {
    const contentType = request.headers.get("content-type") || "";

    if (contentType.includes("application/json")) {
      const body = (await request.json()) as { sampleKey?: string };
      const sample = SAMPLE_BILLS[body.sampleKey || "delhi_winter"] || SAMPLE_BILLS.delhi_winter;
      return NextResponse.json({
        bill: {
          ...sample,
          id: `bill_${Date.now()}`,
          mode: "local-fallback",
        },
      });
    }

    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No bill file uploaded" }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const s3Res = await uploadBillToS3(file.name, buffer, file.type);
    const bill = await extractBillWithTextract(file.name, buffer, s3Res.s3Key);

    return NextResponse.json({ bill });
  } catch (error) {
    console.error("analyze-bill error:", error);
    return NextResponse.json(
      { error: "Failed to analyze utility bill" },
      { status: 500 }
    );
  }
}
