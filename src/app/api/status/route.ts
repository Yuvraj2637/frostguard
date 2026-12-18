import { NextResponse } from "next/server";
import { getAwsConfig, getAwsServiceStates } from "@/lib/aws-config";
import { listProfilesFromDynamoDB } from "@/lib/aws-services";

export async function GET() {
  const cfg = getAwsConfig();
  const services = getAwsServiceStates();
  const profiles = await listProfilesFromDynamoDB();

  return NextResponse.json({
    region: cfg.region,
    hasCredentials: cfg.hasCredentials,
    services,
    savedProfilesCount: profiles.length,
  });
}
