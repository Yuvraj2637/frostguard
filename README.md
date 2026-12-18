# FrostGuard — Smart Winter Heating & Energy Saver

**Live Demo:** https://frostguard-alpha.vercel.app/

Built for **WeMakeDevs AWS Winter Hacks (Dec 17–20, 2026)** by **Team Desiyai**.

FrostGuard helps households cut winter heating electricity bills without sacrificing comfort. Upload a winter utility bill (or test with 1-click regional samples), fetch a live 7-day cold-weather forecast, and generate a personalized room-by-room heating schedule, insulation quick-wins, and cold-snap alerts.

## Where AWS Fits

### AWS Open-Source & IaC Tools
- **AWS SAM (`template.yaml`)**: Defines the S3 bucket, DynamoDB table, and SNS topic for one-command provisioning (`sam deploy --guided`).
- **AWS SDK for JavaScript v3 (`@aws-sdk/*`)**: Direct integration in Next.js API routes.

### AWS Cloud Services
1. **Amazon S3**: Stores uploaded winter utility bills (`src/lib/aws-services.ts`).
2. **Amazon Textract**: Extracts kWh usage, tariff, and billing totals from uploaded PDF/image bills (`DetectDocumentTextCommand`).
3. **Amazon Bedrock**: Generates personalized winter heating strategies and quick-wins via `ConverseCommand` (`us.amazon.nova-lite-v1:0`).
4. **Amazon DynamoDB**: Persists household profiles and savings plans (`PutCommand`, `ScanCommand`).
5. **Amazon SNS**: Publishes cold-snap alerts when forecast temperatures drop below threshold (`PublishCommand`).

> **Dual-Mode Architecture:** Every AWS service automatically falls back to a local thermodynamic & OCR engine when AWS credentials aren't configured in `.env.local`, so the app runs and demos cleanly out of the box—and switches to **Live AWS** the moment credentials are added.

## Quick Start

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

To connect your live AWS account, copy `.env.example` to `.env.local` and fill in your IAM credentials and resource names (or deploy `template.yaml` with `sam deploy --guided`).
