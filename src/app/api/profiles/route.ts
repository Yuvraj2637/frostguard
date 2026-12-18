import { NextResponse } from "next/server";
import { listProfilesFromDynamoDB } from "@/lib/aws-services";

export async function GET() {
  const profiles = await listProfilesFromDynamoDB();
  return NextResponse.json({ profiles });
}
