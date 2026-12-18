import type { AwsServiceState } from "./types";

export interface AwsRuntimeConfig {
  region: string;
  hasCredentials: boolean;
  s3Bucket?: string;
  dynamoTable?: string;
  bedrockModelId: string;
  snsTopicArn?: string;
}

export function getAwsConfig(): AwsRuntimeConfig {
  const region = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || "us-east-1";
  const hasCredentials = Boolean(
    process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
  );

  return {
    region,
    hasCredentials,
    s3Bucket: process.env.FROSTGUARD_S3_BUCKET || undefined,
    dynamoTable: process.env.FROSTGUARD_DYNAMODB_TABLE || undefined,
    bedrockModelId:
      process.env.FROSTGUARD_BEDROCK_MODEL_ID || "us.amazon.nova-lite-v1:0",
    snsTopicArn: process.env.FROSTGUARD_SNS_TOPIC_ARN || undefined,
  };
}

export function getAwsServiceStates(): AwsServiceState[] {
  const cfg = getAwsConfig();

  return [
    {
      service: "Amazon S3",
      mode: cfg.hasCredentials && cfg.s3Bucket ? "aws-live" : "local-fallback",
      detail:
        cfg.hasCredentials && cfg.s3Bucket
          ? `Bucket: ${cfg.s3Bucket} (${cfg.region})`
          : "Local bill buffer (set FROSTGUARD_S3_BUCKET + AWS keys for live S3)",
    },
    {
      service: "Amazon Textract",
      mode: cfg.hasCredentials ? "aws-live" : "local-fallback",
      detail: cfg.hasCredentials
        ? `DetectDocumentText (${cfg.region})`
        : "Local OCR/bill parser (set AWS keys for live Textract)",
    },
    {
      service: "Amazon Bedrock",
      mode: cfg.hasCredentials ? "aws-live" : "local-fallback",
      detail: cfg.hasCredentials
        ? `Converse API: ${cfg.bedrockModelId}`
        : "Local thermodynamic planner (set AWS keys for live Bedrock)",
    },
    {
      service: "Amazon DynamoDB",
      mode: cfg.hasCredentials && cfg.dynamoTable ? "aws-live" : "local-fallback",
      detail:
        cfg.hasCredentials && cfg.dynamoTable
          ? `Table: ${cfg.dynamoTable} (${cfg.region})`
          : "Local JSON store (set FROSTGUARD_DYNAMODB_TABLE + AWS keys for live DynamoDB)",
    },
    {
      service: "Amazon SNS",
      mode: cfg.hasCredentials && cfg.snsTopicArn ? "aws-live" : "local-fallback",
      detail:
        cfg.hasCredentials && cfg.snsTopicArn
          ? `Topic configured (${cfg.region})`
          : "Local alert preview (set FROSTGUARD_SNS_TOPIC_ARN + AWS keys for live SNS)",
    },
  ];
}
