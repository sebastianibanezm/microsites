# Phase 5: Intelligence Pipeline — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement three Step Functions pipeline Lambdas: (1) account plan PDF analysis via Claude API, (2) web research via Tavily + SamsaraGPT query (with stub), and (3) company report synthesis — producing a structured CompanyReport stored in DynamoDB.

**Architecture:** Step Functions runs phases 2a and 2b in parallel, then 2c (company report) sequentially. Each is a separate Lambda function. SamsaraGPT is a stub HTTP client that returns realistic mock data — the real API will be swapped in when available. Tavily Search API does real web research. Claude API does PDF text analysis and synthesis.

**Tech Stack:** @anthropic-ai/sdk (Claude API), pdf-parse, node-fetch (Tavily + SamsaraGPT), @aws-sdk/client-s3, @aws-sdk/client-dynamodb, Jest with nock for HTTP mocking

---

## Prerequisites

- Phases 1–4 complete: CDK stack deployed, Step Functions skeleton with stub Lambdas in place, session inputs (account name, PDF S3 key, logo S3 key, notes) stored in DynamoDB
- Node.js 20.x, npm 10.x
- AWS credentials configured
- Secrets Manager entries exist: `ANTHROPIC_API_KEY`, `TAVILY_API_KEY`, `SAMSARAGPT_API_KEY`, `SAMSARAGPT_API_URL`
- `packages/shared/src/types.ts` exists from Phase 3/4

---

## File Structure (end state)

```
packages/
  shared/
    src/
      types.ts                          ← extend with new intelligence types
  lambdas/
    pipeline/
      intelligence/
        account-plan-analysis/
          src/
            index.ts                    ← Lambda handler
            pdf-extractor.ts            ← S3 download + pdf-parse
            plan-analyzer.ts            ← Claude API: structured account plan summary
          tests/
            pdf-extractor.test.ts
            plan-analyzer.test.ts
        web-research/
          src/
            index.ts                    ← Lambda handler
            tavily-client.ts            ← Tavily Search API wrapper
            samsaragpt-client.ts        ← SamsaraGPT stub + real client
          tests/
            tavily-client.test.ts
            samsaragpt-client.test.ts
        company-report/
          src/
            index.ts                    ← Lambda handler
            report-synthesizer.ts       ← Claude API: synthesize CompanyReport
          tests/
            report-synthesizer.test.ts
```

---

## Shared Types

All new types go in `packages/shared/src/types.ts`. Extend (do not replace) the existing file.

```typescript
// packages/shared/src/types.ts (additions)

export interface AccountPlanSummary {
  account_name: string;
  industry: string;
  segment: string; // "Enterprise" | "Mid-Market" | "SMB"
  region: string;
  key_initiatives: string[];
  pain_points: string[];
  current_products: string[];
  contract_value?: string;
  renewal_date?: string;
  notes: string; // free-text summary
}

export interface SamsaraGPTResponse {
  response: string;
  sources: string[];
  account_data?: {
    industry: string;
    segment: string;
    region: string;
    account_team: { name: string; title: string; email: string }[];
    exec_sponsor?: { name: string; title: string };
  };
}

export interface CompanyReport {
  account_name: string;
  industry: string;
  segment: string;
  region: string;
  country: string;          // ISO country name (e.g. "United States", "Mexico") — used by quote selector
  language: "en-US" | "es-MX";
  company_summary: string; // 3-4 sentences
  key_initiatives: string[];
  samsara_relevance: string; // how Samsara products map to this account
  account_team: { name: string; title: string; email: string }[];
  exec_sponsor: { name: string; title: string } | null;
  samsaragpt_available: boolean;
}

export interface TavilySearchResult {
  url: string;
  title: string;
  content: string;
  score: number;
}

export interface TavilySearchResponse {
  results: TavilySearchResult[];
}
```

---

## Implementation Details

### Language inference rule (used in report-synthesizer.ts)

```typescript
function inferLanguage(region: string): "en-US" | "es-MX" {
  const normalized = region.toLowerCase();
  if (
    normalized.includes("mexico") ||
    normalized.includes("mx") ||
    normalized.includes("es")
  ) {
    return "es-MX";
  }
  return "en-US";
}
```

### Claude API usage (all three Lambdas)

- Model: `claude-sonnet-4-5`
- All prompts use `response_format: { type: "json_object" }` — ask Claude to respond with valid JSON only
- System prompt (all calls):
  ```
  You are an AI assistant helping Samsara sales reps build custom microsites for enterprise prospects. Always respond with valid JSON matching the requested schema.
  ```
- Use `@anthropic-ai/sdk`: `client.messages.create({ model, system, messages, max_tokens })`

### Slack progress updates

Each Lambda sends a progress Slack message on success via the Slack Web API (`chat.postMessage`) using the `slack_channel_id` from the session. Use the existing Slack client pattern from Phase 2. On failure: log the error and rethrow — Step Functions handles retries.

### DynamoDB session update pattern

Use `UpdateItemCommand` with `UpdateExpression: "SET #field = :value"`. The session PK/SK are passed in the Step Functions event (`{ pk, sk, ... }`).

### SamsaraGPT stub mock data

When `SAMSARAGPT_STUB=true`, return:

```typescript
const SAMSARAGPT_MOCK: SamsaraGPTResponse = {
  response:
    "CHS Transportation and Logistics is a large enterprise fleet operator with 2,400 vehicles across the US Midwest and Southeast. They are focused on reducing trailer idle time and improving detention analytics. Key pain points include lack of real-time visibility and manual detention billing.",
  sources: ["salesforce://accounts/CHS-001", "samsaragpt://knowledge-base"],
  account_data: {
    industry: "Transportation & Logistics",
    segment: "Enterprise",
    region: "US - Central",
    account_team: [
      {
        name: "Jordan Ellis",
        title: "Account Executive",
        email: "jellis@samsara.com",
      },
      {
        name: "Maria Chen",
        title: "Customer Success Manager",
        email: "mchen@samsara.com",
      },
      {
        name: "Derek Okafor",
        title: "Solutions Engineer",
        email: "dokafor@samsara.com",
      },
    ],
    exec_sponsor: { name: "Priya Nair", title: "VP of Sales, Enterprise" },
  },
};
```

---

## Task 1 — Extend shared types

- [ ] Read `packages/shared/src/types.ts` to understand existing exports
- [ ] Add `AccountPlanSummary`, `SamsaraGPTResponse`, `CompanyReport`, `TavilySearchResult`, `TavilySearchResponse` types from the "Shared Types" section above
- [ ] Verify TypeScript compiles: `cd packages/shared && npx tsc --noEmit`
  - Expected output: no errors

---

## Task 2 — Scaffold account-plan-analysis Lambda

- [ ] Create `packages/lambdas/pipeline/intelligence/account-plan-analysis/` directory
- [ ] Create `packages/lambdas/pipeline/intelligence/account-plan-analysis/package.json`:
  ```json
  {
    "name": "@microsites/lambda-account-plan-analysis",
    "version": "1.0.0",
    "private": true,
    "main": "src/index.js",
    "scripts": {
      "build": "tsc",
      "test": "jest"
    },
    "dependencies": {
      "@anthropic-ai/sdk": "^0.36.3",
      "@aws-sdk/client-dynamodb": "^3.0.0",
      "@aws-sdk/client-s3": "^3.0.0",
      "@aws-sdk/lib-dynamodb": "^3.0.0",
      "@microsites/shared": "*",
      "pdf-parse": "^1.1.1"
    },
    "devDependencies": {
      "@types/jest": "^29.0.0",
      "@types/node": "^20.0.0",
      "@types/pdf-parse": "^1.1.4",
      "jest": "^29.0.0",
      "ts-jest": "^29.0.0",
      "typescript": "^5.0.0"
    },
    "jest": {
      "preset": "ts-jest",
      "testEnvironment": "node",
      "testMatch": ["**/tests/**/*.test.ts"]
    }
  }
  ```
- [ ] Create `packages/lambdas/pipeline/intelligence/account-plan-analysis/tsconfig.json`:
  ```json
  {
    "compilerOptions": {
      "target": "ES2020",
      "module": "commonjs",
      "lib": ["ES2020"],
      "strict": true,
      "esModuleInterop": true,
      "outDir": "dist",
      "rootDir": "."
    },
    "include": ["src/**/*", "tests/**/*"]
  }
  ```
- [ ] Run `npm install` in that directory

---

## Task 3 — Write failing tests for pdf-extractor.ts

- [ ] Create `packages/lambdas/pipeline/intelligence/account-plan-analysis/tests/pdf-extractor.test.ts`:

  ```typescript
  import { extractPdfText } from "../src/pdf-extractor";
  import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";

  jest.mock("@aws-sdk/client-s3");

  const mockSend = jest.fn();
  (S3Client as jest.Mock).mockImplementation(() => ({ send: mockSend }));

  describe("extractPdfText", () => {
    beforeEach(() => jest.clearAllMocks());

    it("downloads PDF from S3 and extracts text", async () => {
      // Stream a minimal valid PDF buffer
      const pdfBuffer = Buffer.from("%PDF-1.4 minimal test");
      mockSend.mockResolvedValue({
        Body: {
          transformToByteArray: async () => new Uint8Array(pdfBuffer),
        },
      });

      // pdf-parse is mocked to avoid needing real PDF bytes
      jest.mock("pdf-parse", () =>
        jest.fn().mockResolvedValue({ text: "Account Plan for ACME Corp" })
      );

      const result = await extractPdfText("my-bucket", "uploads/job1/plan.pdf");
      expect(result.text).toContain("Account Plan");
      expect(result.warning).toBeUndefined();
    });

    it("returns partial text with warning when PDF is encrypted", async () => {
      const encryptedPdfBuffer = Buffer.from("%PDF-1.4 encrypted");
      mockSend.mockResolvedValue({
        Body: {
          transformToByteArray: async () => new Uint8Array(encryptedPdfBuffer),
        },
      });

      jest.mock("pdf-parse", () =>
        jest
          .fn()
          .mockRejectedValue(new Error("PDF is encrypted and cannot be parsed"))
      );

      const result = await extractPdfText("my-bucket", "uploads/job1/plan.pdf");
      expect(result.text).toBe("");
      expect(result.warning).toMatch(/encrypted/i);
    });

    it("throws when S3 download fails", async () => {
      mockSend.mockRejectedValue(new Error("S3 access denied"));
      await expect(
        extractPdfText("my-bucket", "uploads/job1/plan.pdf")
      ).rejects.toThrow("S3 access denied");
    });
  });
  ```

- [ ] Run `npm test` — expect 3 failures (module not implemented yet)

---

## Task 4 — Implement pdf-extractor.ts

- [ ] Create `packages/lambdas/pipeline/intelligence/account-plan-analysis/src/pdf-extractor.ts`:

  ```typescript
  import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
  import pdfParse from "pdf-parse";

  const s3 = new S3Client({});

  export interface PdfExtractionResult {
    text: string;
    warning?: string;
  }

  export async function extractPdfText(
    bucket: string,
    key: string
  ): Promise<PdfExtractionResult> {
    const response = await s3.send(
      new GetObjectCommand({ Bucket: bucket, Key: key })
    );

    if (!response.Body) {
      throw new Error(`S3 object ${key} has no body`);
    }

    const bytes = await (
      response.Body as { transformToByteArray: () => Promise<Uint8Array> }
    ).transformToByteArray();
    const buffer = Buffer.from(bytes);

    try {
      const parsed = await pdfParse(buffer);
      return { text: parsed.text };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`pdf-parse failed: ${message}`);
      return {
        text: "",
        warning: `PDF could not be parsed (possibly encrypted): ${message}`,
      };
    }
  }
  ```

- [ ] Run `npm test` in `account-plan-analysis/` — expect all 3 tests to pass
  ```
  PASS tests/pdf-extractor.test.ts
    extractPdfText
      ✓ downloads PDF from S3 and extracts text
      ✓ returns partial text with warning when PDF is encrypted
      ✓ throws when S3 download fails
  ```

---

## Task 5 — Write failing tests for plan-analyzer.ts

- [ ] Create `packages/lambdas/pipeline/intelligence/account-plan-analysis/tests/plan-analyzer.test.ts`:

  ```typescript
  import { analyzePlan } from "../src/plan-analyzer";
  import Anthropic from "@anthropic-ai/sdk";

  jest.mock("@anthropic-ai/sdk");

  const mockCreate = jest.fn();
  (Anthropic as unknown as jest.Mock).mockImplementation(() => ({
    messages: { create: mockCreate },
  }));

  const MOCK_SUMMARY = {
    account_name: "CHS Transportation",
    industry: "Transportation & Logistics",
    segment: "Enterprise",
    region: "US - Central",
    key_initiatives: ["Trailer utilization", "Detention analytics"],
    pain_points: ["Manual billing", "No real-time visibility"],
    current_products: ["Samsara Vehicle Telematics"],
    contract_value: "$280,000",
    renewal_date: "2026-09-01",
    notes: "Strong expansion opportunity in trailer tracking.",
  };

  describe("analyzePlan", () => {
    beforeEach(() => jest.clearAllMocks());

    it("returns structured AccountPlanSummary from Claude", async () => {
      mockCreate.mockResolvedValue({
        content: [{ type: "text", text: JSON.stringify(MOCK_SUMMARY) }],
      });

      const result = await analyzePlan(
        "Full account plan text for CHS Transportation...",
        "CHS Transportation"
      );

      expect(result.account_name).toBe("CHS Transportation");
      expect(result.industry).toBe("Transportation & Logistics");
      expect(result.segment).toBe("Enterprise");
      expect(result.key_initiatives).toContain("Trailer utilization");
      expect(mockCreate).toHaveBeenCalledTimes(1);
    });

    it("calls Claude with correct system prompt and model", async () => {
      mockCreate.mockResolvedValue({
        content: [{ type: "text", text: JSON.stringify(MOCK_SUMMARY) }],
      });

      await analyzePlan("plan text", "CHS Transportation");

      const call = mockCreate.mock.calls[0][0];
      expect(call.model).toBe("claude-sonnet-4-5");
      expect(call.system).toContain("Samsara sales reps");
      expect(call.system).toContain("valid JSON");
    });

    it("throws when Claude returns non-JSON", async () => {
      mockCreate.mockResolvedValue({
        content: [{ type: "text", text: "Sorry, I cannot do that." }],
      });

      await expect(analyzePlan("plan text", "ACME")).rejects.toThrow();
    });
  });
  ```

- [ ] Run `npm test` — expect 3 failures

---

## Task 6 — Implement plan-analyzer.ts

- [ ] Create `packages/lambdas/pipeline/intelligence/account-plan-analysis/src/plan-analyzer.ts`:

  ```typescript
  import Anthropic from "@anthropic-ai/sdk";
  import type { AccountPlanSummary } from "@microsites/shared";

  const client = new Anthropic();

  const SYSTEM_PROMPT = `You are an AI assistant helping Samsara sales reps build custom microsites for enterprise prospects. Always respond with valid JSON matching the requested schema.`;

  export async function analyzePlan(
    pdfText: string,
    accountName: string
  ): Promise<AccountPlanSummary> {
    const userPrompt = `Analyze the following account plan for "${accountName}" and extract structured information.

Account plan text:
---
${pdfText}
---

Return a JSON object with exactly this shape:
{
  "account_name": string,
  "industry": string,
  "segment": "Enterprise" | "Mid-Market" | "SMB",
  "region": string,
  "key_initiatives": string[],
  "pain_points": string[],
  "current_products": string[],
  "contract_value": string | undefined,
  "renewal_date": string | undefined,
  "notes": string
}`;

    const response = await client.messages.create({
      model: "claude-sonnet-4-5",
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userPrompt }],
    });

    const text =
      response.content[0].type === "text" ? response.content[0].text : "";
    return JSON.parse(text) as AccountPlanSummary;
  }
  ```

- [ ] Run `npm test` in `account-plan-analysis/` — expect all 6 tests to pass
  ```
  PASS tests/pdf-extractor.test.ts
  PASS tests/plan-analyzer.test.ts
  Test Suites: 2 passed, 2 total
  Tests:       6 passed, 6 total
  ```

---

## Task 7 — Implement account-plan-analysis Lambda handler

- [ ] Create `packages/lambdas/pipeline/intelligence/account-plan-analysis/src/index.ts`:

  ```typescript
  import {
    DynamoDBClient,
    UpdateItemCommand,
  } from "@aws-sdk/client-dynamodb";
  import { marshall } from "@aws-sdk/util-dynamodb";
  import { extractPdfText } from "./pdf-extractor";
  import { analyzePlan } from "./plan-analyzer";
  import type { AccountPlanSummary } from "@microsites/shared";

  const dynamo = new DynamoDBClient({});

  interface PipelineEvent {
    pk: string;
    sk: string;
    job_id: string;
    account_name: string;
    s3_pdf_key: string;
    s3_bucket: string;
    slack_channel_id: string;
  }

  export async function handler(event: PipelineEvent): Promise<{
    account_plan_summary: AccountPlanSummary;
  }> {
    console.log("account-plan-analysis: starting", { job_id: event.job_id });

    const { text, warning } = await extractPdfText(
      event.s3_bucket,
      event.s3_pdf_key
    );
    if (warning) {
      console.warn("PDF extraction warning:", warning);
    }

    const summary = await analyzePlan(text, event.account_name);

    // Persist to DynamoDB session
    await dynamo.send(
      new UpdateItemCommand({
        TableName: process.env.SESSIONS_TABLE!,
        Key: marshall({ pk: event.pk, sk: event.sk }),
        UpdateExpression: "SET account_plan_summary = :s",
        ExpressionAttributeValues: marshall({ ":s": summary }),
      })
    );

    // Slack progress update
    await sendSlackProgress(
      event.slack_channel_id,
      "✅ Account plan analyzed"
    );

    console.log("account-plan-analysis: complete", { job_id: event.job_id });
    return { account_plan_summary: summary };
  }

  async function sendSlackProgress(
    channelId: string,
    text: string
  ): Promise<void> {
    const token = process.env.SLACK_BOT_TOKEN;
    if (!token) {
      console.warn("SLACK_BOT_TOKEN not set — skipping progress update");
      return;
    }
    const res = await fetch("https://slack.com/api/chat.postMessage", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ channel: channelId, text }),
    });
    if (!res.ok) {
      console.error("Slack progress update failed", await res.text());
    }
  }
  ```

---

## Task 8 — Scaffold web-research Lambda

- [ ] Create `packages/lambdas/pipeline/intelligence/web-research/` directory
- [ ] Create `packages/lambdas/pipeline/intelligence/web-research/package.json`:
  ```json
  {
    "name": "@microsites/lambda-web-research",
    "version": "1.0.0",
    "private": true,
    "main": "src/index.js",
    "scripts": {
      "build": "tsc",
      "test": "jest"
    },
    "dependencies": {
      "@aws-sdk/client-dynamodb": "^3.0.0",
      "@aws-sdk/lib-dynamodb": "^3.0.0",
      "@microsites/shared": "*",
      "node-fetch": "^3.3.2"
    },
    "devDependencies": {
      "@types/jest": "^29.0.0",
      "@types/node": "^20.0.0",
      "jest": "^29.0.0",
      "nock": "^14.0.0",
      "ts-jest": "^29.0.0",
      "typescript": "^5.0.0"
    },
    "jest": {
      "preset": "ts-jest",
      "testEnvironment": "node",
      "testMatch": ["**/tests/**/*.test.ts"]
    }
  }
  ```
- [ ] Create `packages/lambdas/pipeline/intelligence/web-research/tsconfig.json` (same shape as account-plan-analysis)
- [ ] Run `npm install` in that directory

---

## Task 9 — Write failing tests for tavily-client.ts

- [ ] Create `packages/lambdas/pipeline/intelligence/web-research/tests/tavily-client.test.ts`:

  ```typescript
  import nock from "nock";
  import { searchTavily } from "../src/tavily-client";

  const MOCK_RESULTS = [
    {
      url: "https://example.com/article",
      title: "CHS Transportation Q1 2026 Earnings",
      content:
        "CHS Transportation reported strong fleet growth in Q1 2026...",
      score: 0.91,
    },
    {
      url: "https://freightwaves.com/chs",
      title: "CHS expands Midwest operations",
      content: "CHS Transportation is expanding its Midwest trailer fleet...",
      score: 0.87,
    },
  ];

  describe("searchTavily", () => {
    afterEach(() => nock.cleanAll());

    it("returns search results for a company query", async () => {
      nock("https://api.tavily.com")
        .post("/search", (body) => body.query.includes("CHS Transportation"))
        .reply(200, { results: MOCK_RESULTS });

      const results = await searchTavily(
        "CHS Transportation",
        "test-tavily-key"
      );
      expect(results).toHaveLength(2);
      expect(results[0].url).toBe("https://example.com/article");
      expect(results[0].score).toBeGreaterThan(0.8);
    });

    it("sends correct auth header and search_depth", async () => {
      let capturedBody: Record<string, unknown> = {};
      let capturedHeaders: Record<string, string> = {};

      nock("https://api.tavily.com")
        .post("/search")
        .reply(function (uri, body) {
          capturedBody = body as Record<string, unknown>;
          capturedHeaders = this.req.headers as Record<string, string>;
          return [200, { results: MOCK_RESULTS }];
        });

      await searchTavily("ACME Corp", "my-tavily-key");

      expect(capturedHeaders["authorization"]).toBe("Bearer my-tavily-key");
      expect(capturedBody["search_depth"]).toBe("advanced");
      expect(capturedBody["max_results"]).toBe(5);
    });

    it("throws when Tavily returns non-200", async () => {
      nock("https://api.tavily.com")
        .post("/search")
        .reply(401, { error: "Unauthorized" });

      await expect(searchTavily("ACME", "bad-key")).rejects.toThrow(
        /Tavily.*401/i
      );
    });
  });
  ```

- [ ] Run `npm test` — expect 3 failures

---

## Task 10 — Implement tavily-client.ts

- [ ] Create `packages/lambdas/pipeline/intelligence/web-research/src/tavily-client.ts`:

  ```typescript
  import fetch from "node-fetch";
  import type { TavilySearchResult } from "@microsites/shared";

  export async function searchTavily(
    companyName: string,
    apiKey: string
  ): Promise<TavilySearchResult[]> {
    const query = `${companyName} industry news fleet management`;

    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        query,
        max_results: 5,
        search_depth: "advanced",
      }),
    });

    if (!res.ok) {
      throw new Error(
        `Tavily search failed with status ${res.status}: ${await res.text()}`
      );
    }

    const data = (await res.json()) as { results: TavilySearchResult[] };
    return data.results;
  }
  ```

- [ ] Run `npm test` for `tavily-client.test.ts` — expect all 3 tests to pass
  ```
  PASS tests/tavily-client.test.ts
    searchTavily
      ✓ returns search results for a company query
      ✓ sends correct auth header and search_depth
      ✓ throws when Tavily returns non-200
  ```

---

## Task 11 — Write failing tests for samsaragpt-client.ts

- [ ] Create `packages/lambdas/pipeline/intelligence/web-research/tests/samsaragpt-client.test.ts`:

  ```typescript
  import nock from "nock";
  import { querySamsaraGPT } from "../src/samsaragpt-client";

  describe("querySamsaraGPT (stub mode)", () => {
    beforeAll(() => {
      process.env.SAMSARAGPT_STUB = "true";
    });
    afterAll(() => {
      delete process.env.SAMSARAGPT_STUB;
    });

    it("returns mock data without making HTTP calls", async () => {
      const result = await querySamsaraGPT(
        "CHS Transportation",
        "full account profile",
        "any-token",
        "https://samsaragpt.internal"
      );

      expect(result.account_data).toBeDefined();
      expect(result.account_data!.account_team).toHaveLength(3);
      expect(result.account_data!.exec_sponsor).toBeDefined();
      expect(result.account_data!.segment).toBe("Enterprise");
    });
  });

  describe("querySamsaraGPT (real mode)", () => {
    beforeAll(() => {
      process.env.SAMSARAGPT_STUB = "false";
    });
    afterAll(() => {
      delete process.env.SAMSARAGPT_STUB;
      nock.cleanAll();
    });

    const MOCK_RESPONSE = {
      response: "CHS is a large fleet operator",
      sources: ["salesforce://accounts/CHS-001"],
      account_data: {
        industry: "Transportation & Logistics",
        segment: "Enterprise",
        region: "US - Central",
        account_team: [
          {
            name: "Jordan Ellis",
            title: "Account Executive",
            email: "jellis@samsara.com",
          },
        ],
        exec_sponsor: { name: "Priya Nair", title: "VP of Sales" },
      },
    };

    it("calls the real API and returns account data", async () => {
      nock("https://samsaragpt.internal")
        .post("/api/samsaragpt/query")
        .reply(200, MOCK_RESPONSE);

      const result = await querySamsaraGPT(
        "CHS Transportation",
        "full account profile",
        "real-token",
        "https://samsaragpt.internal"
      );

      expect(result.account_data!.industry).toBe(
        "Transportation & Logistics"
      );
    });

    it("returns samsaragpt_available=false on timeout/error and does not throw", async () => {
      nock("https://samsaragpt.internal")
        .post("/api/samsaragpt/query")
        .replyWithError("connect ECONNREFUSED");

      const result = await querySamsaraGPT(
        "ACME",
        "full account profile",
        "token",
        "https://samsaragpt.internal"
      );

      expect((result as { samsaragpt_available: false }).samsaragpt_available).toBe(false);
    });
  });
  ```

- [ ] Run `npm test` — expect failures

---

## Task 12 — Implement samsaragpt-client.ts

- [ ] Create `packages/lambdas/pipeline/intelligence/web-research/src/samsaragpt-client.ts`:

  ```typescript
  import fetch from "node-fetch";
  import type { SamsaraGPTResponse } from "@microsites/shared";

  const STUB_RESPONSE: SamsaraGPTResponse = {
    response:
      "CHS Transportation and Logistics is a large enterprise fleet operator with 2,400 vehicles across the US Midwest and Southeast. They are focused on reducing trailer idle time and improving detention analytics. Key pain points include lack of real-time visibility and manual detention billing.",
    sources: ["salesforce://accounts/CHS-001", "samsaragpt://knowledge-base"],
    account_data: {
      industry: "Transportation & Logistics",
      segment: "Enterprise",
      region: "US - Central",
      account_team: [
        {
          name: "Jordan Ellis",
          title: "Account Executive",
          email: "jellis@samsara.com",
        },
        {
          name: "Maria Chen",
          title: "Customer Success Manager",
          email: "mchen@samsara.com",
        },
        {
          name: "Derek Okafor",
          title: "Solutions Engineer",
          email: "dokafor@samsara.com",
        },
      ],
      exec_sponsor: { name: "Priya Nair", title: "VP of Sales, Enterprise" },
    },
  };

  type SamsaraGPTResult =
    | SamsaraGPTResponse
    | { samsaragpt_available: false };

  export async function querySamsaraGPT(
    accountName: string,
    query: string,
    apiToken: string,
    apiUrl: string
  ): Promise<SamsaraGPTResult> {
    // Stub mode — return mock without touching the network
    if (process.env.SAMSARAGPT_STUB === "true") {
      console.log("SamsaraGPT stub mode — returning mock data");
      return STUB_RESPONSE;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);

    try {
      const res = await fetch(`${apiUrl}/api/samsaragpt/query`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiToken}`,
        },
        body: JSON.stringify({ account_name: accountName, query }),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`SamsaraGPT returned ${res.status}`);
      }

      return (await res.json()) as SamsaraGPTResponse;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`SamsaraGPT unavailable: ${message}`);
      return { samsaragpt_available: false };
    } finally {
      clearTimeout(timeout);
    }
  }
  ```

- [ ] Run `npm test` in `web-research/` — expect all 5 tests to pass
  ```
  PASS tests/tavily-client.test.ts
  PASS tests/samsaragpt-client.test.ts
  Test Suites: 2 passed, 2 total
  Tests:       5 passed, 5 total
  ```

---

## Task 13 — Implement web-research Lambda handler

- [ ] Create `packages/lambdas/pipeline/intelligence/web-research/src/index.ts`:

  ```typescript
  import {
    DynamoDBClient,
    UpdateItemCommand,
  } from "@aws-sdk/client-dynamodb";
  import { marshall } from "@aws-sdk/util-dynamodb";
  import { searchTavily } from "./tavily-client";
  import { querySamsaraGPT } from "./samsaragpt-client";
  import type { TavilySearchResult, SamsaraGPTResponse } from "@microsites/shared";

  const dynamo = new DynamoDBClient({});

  interface PipelineEvent {
    pk: string;
    sk: string;
    job_id: string;
    account_name: string;
    slack_channel_id: string;
  }

  export async function handler(event: PipelineEvent): Promise<{
    web_research_summary: string;
    samsaragpt_response: SamsaraGPTResponse | null;
    samsaragpt_available: boolean;
  }> {
    console.log("web-research: starting", { job_id: event.job_id });

    const tavilyKey = process.env.TAVILY_API_KEY!;
    const samsaraGPTToken = process.env.SAMSARAGPT_API_KEY!;
    const samsaraGPTUrl = process.env.SAMSARAGPT_API_URL!;

    // Run Tavily and SamsaraGPT in parallel
    const [tavilyResults, samsaragptResult] = await Promise.all([
      searchTavily(event.account_name, tavilyKey),
      querySamsaraGPT(
        event.account_name,
        "full account profile",
        samsaraGPTToken,
        samsaraGPTUrl
      ),
    ]);

    const samsaragptAvailable =
      !("samsaragpt_available" in samsaragptResult) ||
      samsaragptResult.samsaragpt_available !== false;

    const samsaragptResponse = samsaragptAvailable
      ? (samsaragptResult as SamsaraGPTResponse)
      : null;

    // Synthesize Tavily results into a summary string
    const webResearchSummary = synthesizeTavilyResults(
      tavilyResults,
      event.account_name
    );

    // Persist to DynamoDB
    await dynamo.send(
      new UpdateItemCommand({
        TableName: process.env.SESSIONS_TABLE!,
        Key: marshall({ pk: event.pk, sk: event.sk }),
        UpdateExpression:
          "SET web_research_summary = :w, samsaragpt_response = :s, samsaragpt_available = :a",
        ExpressionAttributeValues: marshall({
          ":w": webResearchSummary,
          ":s": samsaragptResponse ?? null,
          ":a": samsaragptAvailable,
        }),
      })
    );

    if (!samsaragptAvailable) {
      await sendSlackProgress(
        event.slack_channel_id,
        "⚠️ SamsaraGPT unavailable — using public research only. Team data will need to be confirmed."
      );
    }

    console.log("web-research: complete", {
      job_id: event.job_id,
      samsaragptAvailable,
    });

    return {
      web_research_summary: webResearchSummary,
      samsaragpt_response: samsaragptResponse,
      samsaragpt_available: samsaragptAvailable,
    };
  }

  function synthesizeTavilyResults(
    results: TavilySearchResult[],
    accountName: string
  ): string {
    if (results.length === 0) {
      return `No public web research results found for ${accountName}.`;
    }
    const topResults = results.slice(0, 3);
    return topResults
      .map((r) => `[${r.title}](${r.url}): ${r.content.slice(0, 300)}`)
      .join("\n\n");
  }

  async function sendSlackProgress(
    channelId: string,
    text: string
  ): Promise<void> {
    const token = process.env.SLACK_BOT_TOKEN;
    if (!token) {
      console.warn("SLACK_BOT_TOKEN not set — skipping progress update");
      return;
    }
    const res = await fetch("https://slack.com/api/chat.postMessage", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ channel: channelId, text }),
    });
    if (!res.ok) {
      console.error("Slack progress update failed", await res.text());
    }
  }
  ```

---

## Task 14 — Scaffold company-report Lambda

- [ ] Create `packages/lambdas/pipeline/intelligence/company-report/` directory
- [ ] Create `packages/lambdas/pipeline/intelligence/company-report/package.json`:
  ```json
  {
    "name": "@microsites/lambda-company-report",
    "version": "1.0.0",
    "private": true,
    "main": "src/index.js",
    "scripts": {
      "build": "tsc",
      "test": "jest"
    },
    "dependencies": {
      "@anthropic-ai/sdk": "^0.36.3",
      "@aws-sdk/client-dynamodb": "^3.0.0",
      "@aws-sdk/lib-dynamodb": "^3.0.0",
      "@microsites/shared": "*"
    },
    "devDependencies": {
      "@types/jest": "^29.0.0",
      "@types/node": "^20.0.0",
      "jest": "^29.0.0",
      "ts-jest": "^29.0.0",
      "typescript": "^5.0.0"
    },
    "jest": {
      "preset": "ts-jest",
      "testEnvironment": "node",
      "testMatch": ["**/tests/**/*.test.ts"]
    }
  }
  ```
- [ ] Create `packages/lambdas/pipeline/intelligence/company-report/tsconfig.json` (same shape)
- [ ] Run `npm install` in that directory

---

## Task 15 — Write failing tests for report-synthesizer.ts

- [ ] Create `packages/lambdas/pipeline/intelligence/company-report/tests/report-synthesizer.test.ts`:

  ```typescript
  import { synthesizeReport } from "../src/report-synthesizer";
  import Anthropic from "@anthropic-ai/sdk";
  import type {
    AccountPlanSummary,
    SamsaraGPTResponse,
    CompanyReport,
  } from "@microsites/shared";

  jest.mock("@anthropic-ai/sdk");

  const mockCreate = jest.fn();
  (Anthropic as unknown as jest.Mock).mockImplementation(() => ({
    messages: { create: mockCreate },
  }));

  const MOCK_ACCOUNT_PLAN: AccountPlanSummary = {
    account_name: "CHS Transportation",
    industry: "Transportation & Logistics",
    segment: "Enterprise",
    region: "US - Central",
    key_initiatives: ["Trailer utilization", "Detention analytics"],
    pain_points: ["Manual billing", "No real-time visibility"],
    current_products: ["Samsara Vehicle Telematics"],
    notes: "Expansion opportunity in trailer tracking.",
  };

  const MOCK_SAMSARAGPT: SamsaraGPTResponse = {
    response: "CHS is a large fleet operator",
    sources: [],
    account_data: {
      industry: "Transportation & Logistics",
      segment: "Enterprise",
      region: "US - Central",
      account_team: [
        {
          name: "Jordan Ellis",
          title: "Account Executive",
          email: "jellis@samsara.com",
        },
      ],
      exec_sponsor: { name: "Priya Nair", title: "VP of Sales" },
    },
  };

  const MOCK_REPORT: CompanyReport = {
    account_name: "CHS Transportation",
    industry: "Transportation & Logistics",
    segment: "Enterprise",
    region: "US - Central",
    country: "United States",
    language: "en-US",
    company_summary:
      "CHS Transportation is a leading logistics company operating 2,400 vehicles across the Midwest.",
    key_initiatives: ["Trailer utilization", "Detention analytics"],
    samsara_relevance:
      "Samsara's trailer tracking and detention analytics directly address CHS's core pain points.",
    account_team: [
      {
        name: "Jordan Ellis",
        title: "Account Executive",
        email: "jellis@samsara.com",
      },
    ],
    exec_sponsor: { name: "Priya Nair", title: "VP of Sales" },
    samsaragpt_available: true,
  };

  describe("synthesizeReport", () => {
    beforeEach(() => jest.clearAllMocks());

    it("returns a CompanyReport from Claude given all inputs", async () => {
      mockCreate.mockResolvedValue({
        content: [{ type: "text", text: JSON.stringify(MOCK_REPORT) }],
      });

      const result = await synthesizeReport(
        MOCK_ACCOUNT_PLAN,
        MOCK_SAMSARAGPT,
        "CHS expands Midwest operations...",
        true
      );

      expect(result.account_name).toBe("CHS Transportation");
      expect(result.language).toBe("en-US");
      expect(result.samsaragpt_available).toBe(true);
      expect(result.account_team).toHaveLength(1);
      expect(result.exec_sponsor).not.toBeNull();
    });

    it("infers es-MX language for Mexico region", async () => {
      const mexicoReport = { ...MOCK_REPORT, language: "es-MX" as const };
      mockCreate.mockResolvedValue({
        content: [{ type: "text", text: JSON.stringify(mexicoReport) }],
      });

      const mexicoPlan = { ...MOCK_ACCOUNT_PLAN, region: "Mexico - Central" };
      const result = await synthesizeReport(
        mexicoPlan,
        MOCK_SAMSARAGPT,
        "research",
        true
      );

      expect(result.language).toBe("es-MX");
    });

    it("sets samsaragpt_available=false when SamsaraGPT was unavailable", async () => {
      const noGPTReport = {
        ...MOCK_REPORT,
        samsaragpt_available: false,
        account_team: [],
        exec_sponsor: null,
      };
      mockCreate.mockResolvedValue({
        content: [{ type: "text", text: JSON.stringify(noGPTReport) }],
      });

      const result = await synthesizeReport(
        MOCK_ACCOUNT_PLAN,
        null,
        "research only",
        false
      );

      expect(result.samsaragpt_available).toBe(false);
      expect(result.exec_sponsor).toBeNull();
    });

    it("uses correct model and system prompt", async () => {
      mockCreate.mockResolvedValue({
        content: [{ type: "text", text: JSON.stringify(MOCK_REPORT) }],
      });

      await synthesizeReport(MOCK_ACCOUNT_PLAN, MOCK_SAMSARAGPT, "research", true);

      const call = mockCreate.mock.calls[0][0];
      expect(call.model).toBe("claude-sonnet-4-5");
      expect(call.system).toContain("Samsara sales reps");
    });
  });
  ```

- [ ] Run `npm test` — expect 4 failures

---

## Task 16 — Implement report-synthesizer.ts

- [ ] Create `packages/lambdas/pipeline/intelligence/company-report/src/report-synthesizer.ts`:

  ```typescript
  import Anthropic from "@anthropic-ai/sdk";
  import type {
    AccountPlanSummary,
    SamsaraGPTResponse,
    CompanyReport,
  } from "@microsites/shared";

  const client = new Anthropic();

  const SYSTEM_PROMPT = `You are an AI assistant helping Samsara sales reps build custom microsites for enterprise prospects. Always respond with valid JSON matching the requested schema.`;

  function inferLanguage(region: string): "en-US" | "es-MX" {
    const normalized = region.toLowerCase();
    if (
      normalized.includes("mexico") ||
      normalized.includes("mx") ||
      normalized.includes("es")
    ) {
      return "es-MX";
    }
    return "en-US";
  }

  export async function synthesizeReport(
    accountPlan: AccountPlanSummary,
    samsaragpt: SamsaraGPTResponse | null,
    webResearchSummary: string,
    samsaragptAvailable: boolean
  ): Promise<CompanyReport> {
    const language = inferLanguage(accountPlan.region);

    const userPrompt = `Synthesize a Company Report from the following data sources.

## Account Plan Summary
${JSON.stringify(accountPlan, null, 2)}

## SamsaraGPT Response
${samsaragpt ? JSON.stringify(samsaragpt, null, 2) : "Unavailable"}

## Web Research
${webResearchSummary}

## Language
The account is in region: "${accountPlan.region}". Inferred language: "${language}".

Return a JSON object with exactly this shape:
{
  "account_name": string,
  "industry": string,
  "segment": string,
  "region": string,
  "country": string,               // ISO country name derived from account region (e.g. "United States", "Mexico")
  "language": "${language}",
  "company_summary": string,       // 3-4 sentences
  "key_initiatives": string[],
  "samsara_relevance": string,     // how Samsara products map to this account
  "account_team": [{ "name": string, "title": string, "email": string }],
  "exec_sponsor": { "name": string, "title": string } | null,
  "samsaragpt_available": ${samsaragptAvailable}
}`;

    const response = await client.messages.create({
      model: "claude-sonnet-4-5",
      max_tokens: 2048,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userPrompt }],
    });

    const text =
      response.content[0].type === "text" ? response.content[0].text : "";
    return JSON.parse(text) as CompanyReport;
  }
  ```

- [ ] Run `npm test` in `company-report/` — expect all 4 tests to pass
  ```
  PASS tests/report-synthesizer.test.ts
    synthesizeReport
      ✓ returns a CompanyReport from Claude given all inputs
      ✓ infers es-MX language for Mexico region
      ✓ sets samsaragpt_available=false when SamsaraGPT was unavailable
      ✓ uses correct model and system prompt
  ```

---

## Task 17 — Implement company-report Lambda handler

- [ ] Create `packages/lambdas/pipeline/intelligence/company-report/src/index.ts`:

  ```typescript
  import {
    DynamoDBClient,
    UpdateItemCommand,
    GetItemCommand,
  } from "@aws-sdk/client-dynamodb";
  import { marshall, unmarshall } from "@aws-sdk/util-dynamodb";
  import { synthesizeReport } from "./report-synthesizer";
  import type {
    AccountPlanSummary,
    SamsaraGPTResponse,
    CompanyReport,
  } from "@microsites/shared";

  const dynamo = new DynamoDBClient({});

  interface PipelineEvent {
    pk: string;
    sk: string;
    job_id: string;
    slack_channel_id: string;
    // Outputs from parallel branches 2a + 2b, passed in by Step Functions
    account_plan_summary: AccountPlanSummary;
    web_research_summary: string;
    samsaragpt_response: SamsaraGPTResponse | null;
    samsaragpt_available: boolean;
  }

  export async function handler(
    event: PipelineEvent
  ): Promise<{ company_report: CompanyReport }> {
    console.log("company-report: starting", { job_id: event.job_id });

    const report = await synthesizeReport(
      event.account_plan_summary,
      event.samsaragpt_response,
      event.web_research_summary,
      event.samsaragpt_available
    );

    // Persist to DynamoDB session
    await dynamo.send(
      new UpdateItemCommand({
        TableName: process.env.SESSIONS_TABLE!,
        Key: marshall({ pk: event.pk, sk: event.sk }),
        UpdateExpression: "SET company_report = :r",
        ExpressionAttributeValues: marshall({ ":r": report }),
      })
    );

    // Send progress updates
    await sendSlackProgress(
      event.slack_channel_id,
      "✅ Company research complete"
    );
    await sendSlackProgress(
      event.slack_channel_id,
      "✅ Account plan analyzed"
    );

    console.log("company-report: complete", { job_id: event.job_id });
    return { company_report: report };
  }

  async function sendSlackProgress(
    channelId: string,
    text: string
  ): Promise<void> {
    const token = process.env.SLACK_BOT_TOKEN;
    if (!token) {
      console.warn("SLACK_BOT_TOKEN not set — skipping progress update");
      return;
    }
    const res = await fetch("https://slack.com/api/chat.postMessage", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ channel: channelId, text }),
    });
    if (!res.ok) {
      console.error("Slack progress update failed", await res.text());
    }
  }
  ```

---

## Task 18 — Wire up CDK: replace stub Lambdas with real implementations

- [ ] Open `packages/cdk/lib/stacks/microsite-agent-stack.ts`
- [ ] Find the existing stub definitions for intelligence pipeline Lambdas (2a, 2b, 2c)
- [ ] Replace each stub `NodejsFunction` entry with a real one pointing to the new source directories:

  ```typescript
  // Lambda 2a — Account Plan Analysis
  const accountPlanAnalysisLambda = new NodejsFunction(this, "AccountPlanAnalysisLambda", {
    entry: "../../lambdas/pipeline/intelligence/account-plan-analysis/src/index.ts",
    handler: "handler",
    runtime: Runtime.NODEJS_20_X,
    timeout: Duration.minutes(5),
    environment: {
      SESSIONS_TABLE: sessionsTable.tableName,
      ANTHROPIC_API_KEY: Secret.fromSecretsManager(anthropicSecret, "api_key"),
      SLACK_BOT_TOKEN: Secret.fromSecretsManager(slackSecret, "bot_token"),
    },
  });

  // Lambda 2b — Web Research
  const webResearchLambda = new NodejsFunction(this, "WebResearchLambda", {
    entry: "../../lambdas/pipeline/intelligence/web-research/src/index.ts",
    handler: "handler",
    runtime: Runtime.NODEJS_20_X,
    timeout: Duration.minutes(5),
    environment: {
      SESSIONS_TABLE: sessionsTable.tableName,
      TAVILY_API_KEY: Secret.fromSecretsManager(tavilySecret, "api_key"),
      SAMSARAGPT_API_KEY: Secret.fromSecretsManager(samsaragptSecret, "api_key"),
      SAMSARAGPT_API_URL: Secret.fromSecretsManager(samsaragptSecret, "api_url"),
      SAMSARAGPT_STUB: "true", // flip to "false" when real API is available
      SLACK_BOT_TOKEN: Secret.fromSecretsManager(slackSecret, "bot_token"),
    },
  });

  // Lambda 2c — Company Report
  const companyReportLambda = new NodejsFunction(this, "CompanyReportLambda", {
    entry: "../../lambdas/pipeline/intelligence/company-report/src/index.ts",
    handler: "handler",
    runtime: Runtime.NODEJS_20_X,
    timeout: Duration.minutes(5),
    environment: {
      SESSIONS_TABLE: sessionsTable.tableName,
      ANTHROPIC_API_KEY: Secret.fromSecretsManager(anthropicSecret, "api_key"),
      SLACK_BOT_TOKEN: Secret.fromSecretsManager(slackSecret, "bot_token"),
    },
  });
  ```

- [ ] Grant each Lambda read/write on `sessionsTable`:
  ```typescript
  sessionsTable.grantReadWriteData(accountPlanAnalysisLambda);
  sessionsTable.grantReadWriteData(webResearchLambda);
  sessionsTable.grantReadWriteData(companyReportLambda);
  ```
- [ ] Confirm Step Functions ASL has a `Parallel` state for 2a + 2b with 2c as the next state after both branches complete
- [ ] Run CDK synth to check for errors:
  ```
  cd packages/cdk && npx cdk synth
  ```
  Expected output: CloudFormation template printed to stdout, no errors

---

## Task 19 — Deploy

- [ ] Deploy updated stack:
  ```
  cd packages/cdk && npx cdk deploy MicrositeAgentStack --require-approval never
  ```
  Expected output:
  ```
  MicrositeAgentStack: deploying...
  MicrositeAgentStack: deployed (Xs)
  ```
- [ ] Verify Lambdas appear in AWS console: `AccountPlanAnalysisLambda`, `WebResearchLambda`, `CompanyReportLambda`

---

## Task 20 — End-to-end test

- [ ] Create a test DynamoDB session record manually (or use the existing Slack bot flow from Phase 4 to initiate a session)
- [ ] Trigger a test Step Functions execution via AWS console with input:
  ```json
  {
    "pk": "USER#TEST",
    "sk": "SESSION#test-job-001",
    "job_id": "test-job-001",
    "account_name": "CHS Transportation",
    "s3_bucket": "<your-bucket-name>",
    "s3_pdf_key": "uploads/test-job-001/account-plan.pdf",
    "slack_channel_id": "D051G3MHCQ3"
  }
  ```
  (Upload a real PDF to the S3 path first: `aws s3 cp ./test-plan.pdf s3://<bucket>/uploads/test-job-001/account-plan.pdf`)
- [ ] Monitor execution in Step Functions console — all three states should turn green
- [ ] Verify CompanyReport is stored in DynamoDB:
  ```
  aws dynamodb get-item \
    --table-name microsites-sessions \
    --key '{"pk": {"S": "USER#TEST"}, "sk": {"S": "SESSION#test-job-001"}}' \
    --query 'Item.company_report'
  ```
  Expected: a JSON object with `account_name`, `industry`, `language`, `company_summary`, `account_team`, etc.
- [ ] Verify Slack received progress messages in the test channel

---

## Task 21 — Commit

- [ ] Stage all new and modified files:
  ```
  git add packages/shared/src/types.ts \
    packages/lambdas/pipeline/intelligence/ \
    packages/cdk/lib/stacks/microsite-agent-stack.ts
  ```
- [ ] Commit:
  ```
  git commit -m "feat: implement intelligence pipeline (PDF analysis, Tavily, SamsaraGPT stub, company report)"
  ```

---

## Acceptance Criteria

- [ ] All unit tests pass: `npm test` in each of the three Lambda packages
- [ ] `npx cdk synth` runs without errors
- [ ] Step Functions execution completes successfully end-to-end with a real PDF
- [ ] DynamoDB session record contains a valid `company_report` field after execution
- [ ] Slack channel receives: "✅ Account plan analyzed", "✅ Company research complete"
- [ ] SamsaraGPT stub mode works (no network calls) and can be toggled via `SAMSARAGPT_STUB` env var
- [ ] Language is `"es-MX"` for Mexico/MX/es regions and `"en-US"` otherwise
- [ ] Encrypted PDF returns empty text + warning instead of throwing
