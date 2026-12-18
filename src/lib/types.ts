export type ExecutionMode = "aws-live" | "local-fallback";

export interface AwsServiceState {
  service: "Amazon S3" | "Amazon Textract" | "Amazon Bedrock" | "Amazon DynamoDB" | "Amazon SNS";
  mode: ExecutionMode;
  detail: string;
}

export interface BillAnalysis {
  id: string;
  fileName: string;
  provider: string;
  billingPeriod: string;
  totalKwh: number;
  heatingKwh: number;
  tariffPerKwh: number;
  currency: "INR" | "USD";
  totalCost: number;
  heatingCost: number;
  peakHoursNote: string;
  s3Key?: string;
  mode: ExecutionMode;
}

export interface WeatherDay {
  date: string;
  minTempC: number;
  maxTempC: number;
  condition: string;
  heatingDemand: "Low" | "Moderate" | "High" | "Severe";
}

export interface RoomSchedule {
  room: string;
  targetTempC: number;
  activeHours: string;
  ecoTip: string;
  estimatedDailyKwh: number;
}

export interface HeatingPlan {
  id: string;
  createdAt: string;
  city: string;
  homeSizeSqFt: number;
  heaterType: string;
  currentSetpointC: number;
  recommendedSetpointC: number;
  estimatedMonthlySavings: number;
  savingsPercent: number;
  currency: "INR" | "USD";
  co2SavedKg: number;
  summary: string;
  weather: WeatherDay[];
  roomSchedules: RoomSchedule[];
  quickWins: string[];
  coldSnapAlert: {
    triggered: boolean;
    message: string;
  };
  awsTrace: {
    bedrockMode: ExecutionMode;
    dynamoMode: ExecutionMode;
  };
}

export interface SavedProfile {
  id: string;
  createdAt: string;
  city: string;
  homeSizeSqFt: number;
  heaterType: string;
  estimatedMonthlySavings: number;
  savingsPercent: number;
  currency: "INR" | "USD";
  mode: ExecutionMode;
}
