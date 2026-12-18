import { promises as fs } from "node:fs";
import path from "node:path";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { TextractClient, DetectDocumentTextCommand } from "@aws-sdk/client-textract";
import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand, ScanCommand } from "@aws-sdk/lib-dynamodb";
import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";
import { getAwsConfig } from "./aws-config";
import { computeLocalHeatingPlan, parseBillTextToAnalysis } from "./frostguard-engine";
import type { BillAnalysis, ExecutionMode, HeatingPlan, SavedProfile, WeatherDay } from "./types";

const LOCAL_STORE_PATH = path.join("/tmp", "frostguard-profiles.json");

export async function uploadBillToS3(
  fileName: string,
  buffer: Buffer,
  contentType: string
): Promise<{ s3Key?: string; mode: ExecutionMode }> {
  const cfg = getAwsConfig();
  if (!cfg.hasCredentials || !cfg.s3Bucket) {
    return { mode: "local-fallback" };
  }

  try {
    const client = new S3Client({ region: cfg.region });
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
    const s3Key = `bills/${Date.now()}-${safeName}`;
    await client.send(
      new PutObjectCommand({
        Bucket: cfg.s3Bucket,
        Key: s3Key,
        Body: buffer,
        ContentType: contentType || "application/octet-stream",
      })
    );
    return { s3Key, mode: "aws-live" };
  } catch (err) {
    console.warn("S3 upload fallback:", err);
    return { mode: "local-fallback" };
  }
}

export async function extractBillWithTextract(
  fileName: string,
  buffer: Buffer,
  s3Key?: string
): Promise<BillAnalysis> {
  const cfg = getAwsConfig();
  const isTextLike = /\.(txt|csv|json)$/i.test(fileName);

  if (cfg.hasCredentials && !isTextLike) {
    try {
      const client = new TextractClient({ region: cfg.region });
      const res = await client.send(
        new DetectDocumentTextCommand({
          Document: { Bytes: buffer },
        })
      );
      const lines = (res.Blocks || [])
        .filter((b) => b.BlockType === "LINE" && b.Text)
        .map((b) => b.Text!)
        .join("\n");

      if (lines.trim().length > 0) {
        return parseBillTextToAnalysis(lines, fileName, "aws-live", s3Key);
      }
    } catch (err) {
      console.warn("Textract fallback:", err);
    }
  }

  const text = buffer.toString("utf-8");
  return parseBillTextToAnalysis(text, fileName, "local-fallback", s3Key);
}

export async function generatePlanWithBedrock(params: {
  city: string;
  homeSizeSqFt: number;
  heaterType: string;
  currentSetpointC: number;
  bill: BillAnalysis;
  weather: WeatherDay[];
}): Promise<HeatingPlan> {
  const cfg = getAwsConfig();
  const basePlan = computeLocalHeatingPlan(params);
  let bedrockMode: ExecutionMode = "local-fallback";
  let summary = basePlan.summary;
  let quickWins = basePlan.quickWins;

  if (cfg.hasCredentials) {
    try {
      const client = new BedrockRuntimeClient({ region: cfg.region });
      const prompt = `You are FrostGuard, a winter home heating energy advisor.
City: ${params.city}
Home: ${params.homeSizeSqFt} sq ft, Heater: ${params.heaterType}, Current Setpoint: ${params.currentSetpointC}°C
Bill: ${params.bill.totalKwh} kWh total (${params.bill.heatingKwh} kWh heating), Currency: ${params.bill.currency}
7-day Forecast: ${params.weather.map((w) => `${w.date}: ${w.minTempC}..${w.maxTempC}°C`).join(", ")}

Return ONLY valid JSON with keys:
- "summary": concise 2-sentence personalized winter heating strategy
- "quickWins": array of 4 actionable, specific winter energy-saving tips`;

      const res = await client.send(
        new ConverseCommand({
          modelId: cfg.bedrockModelId,
          messages: [{ role: "user", content: [{ text: prompt }] }],
          inferenceConfig: { maxTokens: 450, temperature: 0.3 },
        })
      );

      const text = res.output?.message?.content?.[0]?.text || "";
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as {
          summary?: string;
          quickWins?: string[];
        };
        if (parsed.summary) summary = parsed.summary;
        if (Array.isArray(parsed.quickWins) && parsed.quickWins.length > 0) {
          quickWins = parsed.quickWins.slice(0, 4);
        }
        bedrockMode = "aws-live";
      }
    } catch (err) {
      console.warn("Bedrock fallback:", err);
    }
  }

  const plan: HeatingPlan = {
    ...basePlan,
    id: `plan_${Date.now()}`,
    createdAt: new Date().toISOString(),
    summary,
    quickWins,
    awsTrace: {
      bedrockMode,
      dynamoMode: "local-fallback",
    },
  };

  const dynamoMode = await saveProfileToDynamoDB(plan);
  plan.awsTrace.dynamoMode = dynamoMode;
  return plan;
}

export async function saveProfileToDynamoDB(plan: HeatingPlan): Promise<ExecutionMode> {
  const cfg = getAwsConfig();
  const item: SavedProfile = {
    id: plan.id,
    createdAt: plan.createdAt,
    city: plan.city,
    homeSizeSqFt: plan.homeSizeSqFt,
    heaterType: plan.heaterType,
    estimatedMonthlySavings: plan.estimatedMonthlySavings,
    savingsPercent: plan.savingsPercent,
    currency: plan.currency,
    mode: "local-fallback",
  };

  if (cfg.hasCredentials && cfg.dynamoTable) {
    try {
      const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({ region: cfg.region }));
      item.mode = "aws-live";
      await ddb.send(
        new PutCommand({
          TableName: cfg.dynamoTable,
          Item: item,
        })
      );
      return "aws-live";
    } catch (err) {
      console.warn("DynamoDB save fallback:", err);
      item.mode = "local-fallback";
    }
  }

  const existing = await readLocalProfiles();
  const updated = [item, ...existing].slice(0, 12);
  await fs.writeFile(LOCAL_STORE_PATH, JSON.stringify(updated, null, 2), "utf-8");
  return "local-fallback";
}

export async function listProfilesFromDynamoDB(): Promise<SavedProfile[]> {
  const cfg = getAwsConfig();
  if (cfg.hasCredentials && cfg.dynamoTable) {
    try {
      const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({ region: cfg.region }));
      const res = await ddb.send(
        new ScanCommand({
          TableName: cfg.dynamoTable,
          Limit: 12,
        })
      );
      const items = (res.Items || []) as SavedProfile[];
      return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch (err) {
      console.warn("DynamoDB list fallback:", err);
    }
  }
  return readLocalProfiles();
}

async function readLocalProfiles(): Promise<SavedProfile[]> {
  try {
    const raw = await fs.readFile(LOCAL_STORE_PATH, "utf-8");
    const parsed = JSON.parse(raw) as SavedProfile[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function sendColdSnapAlertSNS(params: {
  city: string;
  message: string;
}): Promise<{ mode: ExecutionMode; messageId: string }> {
  const cfg = getAwsConfig();
  if (cfg.hasCredentials && cfg.snsTopicArn) {
    try {
      const sns = new SNSClient({ region: cfg.region });
      const res = await sns.send(
        new PublishCommand({
          TopicArn: cfg.snsTopicArn,
          Subject: `FrostGuard Cold-Snap Alert: ${params.city}`,
          Message: params.message,
        })
      );
      return {
        mode: "aws-live",
        messageId: res.MessageId || `sns_${Date.now()}`,
      };
    } catch (err) {
      console.warn("SNS publish fallback:", err);
    }
  }

  return {
    mode: "local-fallback",
    messageId: `local_sns_${Date.now()}`,
  };
}
