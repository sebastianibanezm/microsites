# SamsaraGPT Skills Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Create 7 project-local Claude Code skill files that wrap SamsaraGPT OpenAI Assistants, each targeting a specific knowledge domain.

**Architecture:** Each skill is a markdown file with YAML frontmatter placed in `.claude/skills/`. Skills are prompt-enriched: they gather context from the user before calling, then invoke `ask_samsaragpt` with the correct `assistant_id` via the SamsaraGPT MCP server (`packages/mcp/dist/index.js`).

**Tech Stack:** Markdown, YAML frontmatter, SamsaraGPT MCP (already built and registered in `.mcp.json`)

---

## File Structure

**Create (all new files):**
```
.claude/skills/
├── samsara-account-intel.md      # Sales Ops Support — Salesforce + DE/SOS
├── samsara-pricing.md            # PricingTierGPT — FY25/FY26 NA pricing
├── samsara-hr.md                 # General HR — People Zendesk policies
├── samsara-customer-stories.md   # Customer Story Expert — named case studies
├── samsara-value-selling.md      # Generic — CVF, value frameworks
├── samsara-support-kb.md         # Support — kb.samsara.com
└── samsara-sales-intel.md        # 4.5 SamsaraGPT — Crayon/Showpad/Gong
```

**Reference (do not modify):**
- `docs/superpowers/specs/2026-04-16-samsaragpt-skills-design.md` — full design spec with routing logic
- `packages/mcp/src/index.ts` — MCP tool signature: `ask_samsaragpt(assistant_id: string, message: string, reset?: boolean)`

**Important:** Skills are markdown files — no TypeScript, no build step, no unit tests. Verification is a quick frontmatter parse check after each file is created.

---

### Task 1: samsara-account-intel

**Files:**
- Create: `.claude/skills/samsara-account-intel.md`

- [ ] **Step 1: Create the skill file**

Create `.claude/skills/samsara-account-intel.md` with this exact content:

```markdown
---
name: samsara-account-intel
description: "When the user wants intelligence on a specific named account — Salesforce data, contacts, pipeline, renewal timeline, product adoption, account history, risks, or escalations. The account is the subject. Use for 'tell me about [Company]', 'who owns [Account]', 'what's the pipeline for [Company]', 'show me DHL's renewal date'. Not for competitive positioning, objection handling, or general pricing questions."
---

# Samsara Account Intel

Delivers comprehensive intelligence on a specific Samsara account by querying the Sales Ops Support assistant, which has access to Salesforce data (via Slack shortcuts) and the DE/SOS deal enablement folder.

## Before calling the assistant

Gather from the user:
- **Account name** (required)
- **Salesforce Account ID** (optional — include if the user knows it; improves accuracy)
- **What they want** — identify the most relevant:
  - Full profile (contacts, products, history, pipeline)
  - Key contacts and decision-makers only
  - Current pipeline and open opportunities
  - Recent activity and last engagement
  - Renewal timeline and risk signals
  - Support tickets or escalations
  - Expansion history (e.g., "past 3 years")

If the user hasn't specified, ask: "Do you want a full account summary or something specific (contacts, pipeline, renewal)?"

## How to call it

Call `ask_samsaragpt` with:
- `assistant_id`: `asst_lizFbmJKM3CFkiia8h63MiFg`
- `message`: Construct a specific, targeted query. Include the account name (and Salesforce ID if provided). Be explicit about what data to retrieve.

Example message:
> "Give me a full summary of the [Account Name] account (Salesforce ID: [ID if known]). I need: executive contacts and their roles, current open opportunities with stage and close date, products purchased, renewal timeline, and any recent risks or escalations."

Tailor the message to what the user actually asked for — don't always request everything.

## Example queries

- "Give me a summary of Smith Transportation: exec contacts, renewal timeline, open opps."
- "What products has NRC Environmental purchased, and who are their power users?"
- "Find all active opportunities and key blockers for Republic Services."
- "Show expansion trends for DHL over the past 3 years."
- "Who owns the Waste Management account?"
- "What's the renewal date for FedEx and who's the main contact?"
```

- [ ] **Step 2: Verify frontmatter and assistant ID are present**

```bash
node -e "
const fs = require('fs');
const c = fs.readFileSync('.claude/skills/samsara-account-intel.md', 'utf8');
console.assert(c.includes('name: samsara-account-intel'), 'name missing');
console.assert(c.includes('description:'), 'description missing');
console.assert(c.includes('asst_lizFbmJKM3CFkiia8h63MiFg'), 'assistant_id missing');
console.log('OK');
"
```
Expected output: `OK`

- [ ] **Step 3: Commit**

```bash
git add .claude/skills/samsara-account-intel.md
git commit -m "feat: add samsara-account-intel skill"
```

---

### Task 2: samsara-pricing

**Files:**
- Create: `.claude/skills/samsara-pricing.md`

- [ ] **Step 1: Create the skill file**

Create `.claude/skills/samsara-pricing.md`:

```markdown
---
name: samsara-pricing
description: "When the user asks about Samsara product pricing, tiers, SKUs, add-ons, licensing, FY25 vs FY26 changes, discounts, upgrade paths, or tier eligibility. North America only — EMEA pricing is not available. Not for competitive pricing comparisons (use samsara-sales-intel for that)."
---

# Samsara Pricing

Answers pricing questions using FY25 and FY26 North America pricing playbooks (Sales Playbook 1, Sales Playbook 2, NA Sales Playbook). This is the authoritative source for pricing guidance — answers are directly cited from official playbooks.

## Before calling the assistant

Gather from the user:
- **Fiscal year**: FY25 or FY26 (ask if not specified)
- **Region**: North America assumed. If user asks about EMEA/EU, note it's not yet available and proceed with NA if still useful.
- **Product or SKU**: e.g., VG, AT11X, Site Gateway, specific module (ask if not specified)
- **What they need**: base pricing, add-ons, comparison between years, discount eligibility, upgrade path, tier cheat sheet

## How to call it

Call `ask_samsaragpt` with:
- `assistant_id`: `asst_HR9hl7Z1axi1BOazbbvFbNHt`
- `message`: Construct a precise query. Always include FY and product.

Example message:
> "Using the FY26 NA Sales Playbook, what is the pricing for [Product/SKU]? Include base tier, add-on modules, and any available discounts. Cite the source."

## Example queries

- "How does VG tiered pricing change from FY25 to FY26?"
- "What's the FY26 pricing for the AT11X Asset Tag and add-on modules?"
- "Who qualifies for the public sector discount? Is it combinable with other offers?"
- "Give me a cheat sheet on FY26 tier differences for fleet management products."
- "What's the upgrade path from FY25 Essentials to FY26 Professional?"
```

- [ ] **Step 2: Verify**

```bash
node -e "
const fs = require('fs');
const c = fs.readFileSync('.claude/skills/samsara-pricing.md', 'utf8');
console.assert(c.includes('name: samsara-pricing'), 'name missing');
console.assert(c.includes('asst_HR9hl7Z1axi1BOazbbvFbNHt'), 'assistant_id missing');
console.log('OK');
"
```
Expected: `OK`

- [ ] **Step 3: Commit**

```bash
git add .claude/skills/samsara-pricing.md
git commit -m "feat: add samsara-pricing skill"
```

---

### Task 3: samsara-hr

**Files:**
- Create: `.claude/skills/samsara-hr.md`

- [ ] **Step 1: Create the skill file**

Create `.claude/skills/samsara-hr.md`:

```markdown
---
name: samsara-hr
description: "When the user asks about Samsara HR policies, employee benefits, leave (parental, bereavement, sick, disability), payroll, holiday calendars, or HR processes. Answers are region-specific — always include employee location. Not for recruiting, headcount, or finance questions."
---

# Samsara HR

Provides authoritative answers on Samsara People policies by querying the General HR assistant, which has access to the Samsara People Zendesk documentation (benefits, leave policies, compensation guidelines, HR processes, location-specific policies).

Note: The assistant's written responses are helpful guides, but linked policy documents are the sources of truth.

## Before calling the assistant

Gather from the user:
- **Employee location/region** (required — policies differ by country)
- **Topic**: leave type, benefit name, process, form, or policy name
- **What format they need**: step-by-step process, eligibility criteria, links/forms, or general explanation

If location is missing, ask: "What country is the employee based in? HR policies vary by region."

## How to call it

Call `ask_samsaragpt` with:
- `assistant_id`: `asst_o4xV2nh4cpW9RbcBba058Wyw`
- `message`: Include the employee's location in every query. Be specific about what they need.

Example message:
> "For a US-based employee: what are the steps to request short-term disability? Include eligibility criteria, how to apply, and any forms or links."

## Example queries

- "What steps should a US employee take to request short-term disability?"
- "I'm based in Germany — explain the parental leave benefit and how to apply."
- "Link me to the FY27 US holiday calendar."
- "What's the Taiwan overtime policy?"
- "How does bereavement leave work in the UK?"
- "What's the health insurance benefit for employees in Canada?"
```

- [ ] **Step 2: Verify**

```bash
node -e "
const fs = require('fs');
const c = fs.readFileSync('.claude/skills/samsara-hr.md', 'utf8');
console.assert(c.includes('name: samsara-hr'), 'name missing');
console.assert(c.includes('asst_o4xV2nh4cpW9RbcBba058Wyw'), 'assistant_id missing');
console.log('OK');
"
```
Expected: `OK`

- [ ] **Step 3: Commit**

```bash
git add .claude/skills/samsara-hr.md
git commit -m "feat: add samsara-hr skill"
```

---

### Task 4: samsara-customer-stories

**Files:**
- Create: `.claude/skills/samsara-customer-stories.md`

- [ ] **Step 1: Create the skill file**

Create `.claude/skills/samsara-customer-stories.md`:

```markdown
---
name: samsara-customer-stories
description: "When the user needs named customer case studies, real customer quotes, specific success stories, or testimonials — for marketing, sales collateral, or exec comms. The answer should reference real customers by name or industry. Use for 'find a customer story about X', 'which customers have done Y', 'give me a case study for Z vertical'. Not for general value frameworks or hypothetical ROI talking points — use samsara-value-selling for that."
---

# Samsara Customer Stories

Surfaces real Samsara customer success stories, case studies, and testimonials by querying the Customer Story Expert assistant, which has access to Samsara customer story files.

## Before calling the assistant

Gather from the user:
- **What they're building**: sales deck slide, campaign asset, exec brief, one-pager, email
- **Filter criteria** (use any that apply):
  - Industry or vertical (e.g., manufacturing, city fleets, food distribution)
  - Use case (e.g., safety, site visibility, route optimization, fuel savings)
  - Outcome metric (e.g., ROI %, insurance premium reduction, hours saved)
  - Product or hardware (e.g., AI dash cams, Asset Gateways, Environmental Monitors)
  - Region (if relevant)
- **Format needed**: short summary, pull-quote, soundbite, full case study narrative

## How to call it

Call `ask_samsaragpt` with:
- `assistant_id`: `asst_QmIiMfXMTHAJupsQzqRJAYl1`
- `message`: Be specific about filters and format. The more specific, the better the match.

Example message:
> "Find a customer story from a manufacturing company that achieved measurable ROI from Samsara site visibility. I need a 2-3 sentence summary and one strong pull-quote with a metric."

## Example queries

- "Find a site visibility customer story with hard ROI metrics in manufacturing."
- "I need a safety improvement case study from a city fleet customer."
- "Which food distributors cut insurance premiums using Samsara?"
- "Give me 3 customer quotes about AI dash cam ROI for a sales deck."
- "Find a construction customer story that mentions fuel savings or downtime reduction."
```

- [ ] **Step 2: Verify**

```bash
node -e "
const fs = require('fs');
const c = fs.readFileSync('.claude/skills/samsara-customer-stories.md', 'utf8');
console.assert(c.includes('name: samsara-customer-stories'), 'name missing');
console.assert(c.includes('asst_QmIiMfXMTHAJupsQzqRJAYl1'), 'assistant_id missing');
console.log('OK');
"
```
Expected: `OK`

- [ ] **Step 3: Commit**

```bash
git add .claude/skills/samsara-customer-stories.md
git commit -m "feat: add samsara-customer-stories skill"
```

---

### Task 5: samsara-value-selling

**Files:**
- Create: `.claude/skills/samsara-value-selling.md`

- [ ] **Step 1: Create the skill file**

Create `.claude/skills/samsara-value-selling.md`:

```markdown
---
name: samsara-value-selling
description: "When the user wants to connect Samsara products to business value — CVF goals, value/outcome metrics, ROI talking points, business case frameworks, or persona-specific messaging — without referencing a specific named customer. The answer is framework-based or hypothetical. Use for 'what value metrics apply to X vertical', 'build a business case for Y', 'what KPIs matter for Z persona'. Not for named customer stories (use samsara-customer-stories), account data (use samsara-account-intel), or pricing (use samsara-pricing)."
---

# Samsara Value Selling

Translates Samsara products into tangible business value using the Connected Operations Value Framework (CVF), competitor analysis, and Samsara's product knowledge base. Use this to build business cases, identify value metrics, and craft persona-specific ROI messaging.

## Before calling the assistant

Gather from the user:
- **Industry/vertical** (e.g., construction, public sector, food distribution, waste management)
- **Persona**: who is the buyer or stakeholder (e.g., Ops leader, Safety Director, IT manager, CFO)
- **Goal or outcome**: what they're trying to achieve (e.g., reduce downtime, improve safety scores, cut fuel costs, prove ROI to finance)
- **Format**: talking points, value/outcome metrics list, business case framework, KPI summary

## How to call it

Call `ask_samsaragpt` with:
- `assistant_id`: `asst_QFrP89WhB312pAgFyocLzKXk`
- `message`: Include vertical, persona, and goal. Ask for specific CVF metrics where relevant.

Example message:
> "Using the Connected Operations Value Framework, what are the value metrics (leading indicators) and outcome metrics (business KPIs) for a construction fleet Operations Manager trying to reduce roadside breakdowns? Include 3-5 talking points connecting Samsara features to those outcomes."

## Example queries

- "Show value and outcome metrics for reducing roadside breakdowns in construction fleets."
- "What CVF goals are most relevant to a public sector IT manager evaluating Site Gateways?"
- "What KPIs prove success for a beverage distributor using Route Optimization?"
- "Build a value talking track for a Safety Director in waste management."
- "What's the business case for AI dash cams for a CFO in long-haul trucking?"
```

- [ ] **Step 2: Verify**

```bash
node -e "
const fs = require('fs');
const c = fs.readFileSync('.claude/skills/samsara-value-selling.md', 'utf8');
console.assert(c.includes('name: samsara-value-selling'), 'name missing');
console.assert(c.includes('asst_QFrP89WhB312pAgFyocLzKXk'), 'assistant_id missing');
console.log('OK');
"
```
Expected: `OK`

- [ ] **Step 3: Commit**

```bash
git add .claude/skills/samsara-value-selling.md
git commit -m "feat: add samsara-value-selling skill"
```

---

### Task 6: samsara-support-kb

**Files:**
- Create: `.claude/skills/samsara-support-kb.md`

- [ ] **Step 1: Create the skill file**

Create `.claude/skills/samsara-support-kb.md`:

```markdown
---
name: samsara-support-kb
description: "When the user needs product support information — how-to guides, troubleshooting steps, hardware setup, device configuration, or best practices from the Samsara knowledge base (kb.samsara.com). Use for 'how do I set up X', 'why isn't Y working', 'troubleshoot Z', 'step-by-step guide for...'. Not for pricing, HR, account data, or competitive questions."
---

# Samsara Support KB

Provides instant access to Samsara's product support knowledge base (kb.samsara.com) — how-to guides, troubleshooting steps, hardware setup instructions, configuration guides, and best practices.

## Before calling the assistant

Gather from the user:
- **Product or hardware model** (e.g., VG34, AG15, AT11X, Environmental Monitor, Powered Asset Gateway)
- **The specific issue or question** (e.g., won't come online, not reporting location, pairing issue)
- **What format they need**:
  - Step-by-step setup/config guide
  - Troubleshooting: "what to check if..."
  - Link to a support article
  - Best practices for deployment

## How to call it

Call `ask_samsaragpt` with:
- `assistant_id`: `asst_RObYdsuZ5ggklER4N93muPA6`
- `message`: Include the product model and the specific issue or question. Ask for steps or links explicitly.

Example message:
> "Step-by-step: how do I connect an Environmental Monitor to a Powered Asset Gateway? Include any pairing requirements and what to check if it doesn't appear in the dashboard."

## Example queries

- "How do I connect an Environmental Monitor to a Powered Asset Gateway?"
- "What causes a VG not to come online after install, and how do I troubleshoot?"
- "Step-by-step: configure geofence alerts on the AG15."
- "What's the best practice for mounting the AI dash cam for optimal lane detection?"
- "How do I add a new driver to the Samsara platform and assign them to a vehicle?"
```

- [ ] **Step 2: Verify**

```bash
node -e "
const fs = require('fs');
const c = fs.readFileSync('.claude/skills/samsara-support-kb.md', 'utf8');
console.assert(c.includes('name: samsara-support-kb'), 'name missing');
console.assert(c.includes('asst_RObYdsuZ5ggklER4N93muPA6'), 'assistant_id missing');
console.log('OK');
"
```
Expected: `OK`

- [ ] **Step 3: Commit**

```bash
git add .claude/skills/samsara-support-kb.md
git commit -m "feat: add samsara-support-kb skill"
```

---

### Task 7: samsara-sales-intel

**Files:**
- Create: `.claude/skills/samsara-sales-intel.md`

- [ ] **Step 1: Create the skill file**

Create `.claude/skills/samsara-sales-intel.md`:

```markdown
---
name: samsara-sales-intel
description: "When the user needs competitive intelligence, battle cards, objection handling, win/loss trends, Gong call summaries, sales enablement content, or persona-specific pitch guidance. The deal and competitive research assistant — the question is about how to sell, not about a specific account's profile. Use for 'how do we beat [Competitor]', 'top objections for X', 'Gong call summary', 'win/loss trends in Y vertical'. Not for specific account deep-dives (use samsara-account-intel) or pricing (use samsara-pricing)."
---

# Samsara Sales Intel

Delivers tactical and strategic sales enablement using:
- **Crayon**: live competitive intelligence — competitor tracking, battle cards, win/loss trends
- **Showpad**: internal sales enablement content — playbooks, pitch guides, objection handling
- **Gong**: recorded call summaries (provide call ID or link)
- **Salesforce**: opportunity-level data (provide opportunity ID or link)

## Before calling the assistant

Gather from the user:
- **For competitive questions**: competitor name, vertical or deal scenario
- **For objection handling**: the specific objection or common scenario
- **For Gong summaries**: call ID or Salesforce opportunity link
- **Preferred format**: summary table, battlecard bullets, talking points, call highlights

## How to call it

Call `ask_samsaragpt` with:
- `assistant_id`: `asst_lAuBrgSR6ywPHf4mPfiaM6g8`
- `message`: Be specific about competitor, scenario, or what data to pull. Include IDs when referencing Gong or Salesforce.

Example messages:
> "How do we differentiate Samsara against GoMotive for a long-haul trucking fleet? Give me the top 3 differentiators and a rebuttal for 'Motive is cheaper'."

> "Summarize the Gong call [ID/link] and highlight: key objections raised, how they were handled, and suggested next steps."

## Example queries

- "How do we differentiate against GoMotive in long-haul trucking?"
- "Summarize recent win/loss trends in the school transportation vertical."
- "List top 3 objections for AI dash cams and strong rebuttals for each."
- "Pull the summary from Gong call [ID] and highlight key objections."
- "What's our competitive positioning against Verizon Connect in public sector?"
- "Build a battlecard for Samsara vs. Motive for a mid-market fleet deal."
```

- [ ] **Step 2: Verify**

```bash
node -e "
const fs = require('fs');
const c = fs.readFileSync('.claude/skills/samsara-sales-intel.md', 'utf8');
console.assert(c.includes('name: samsara-sales-intel'), 'name missing');
console.assert(c.includes('asst_lAuBrgSR6ywPHf4mPfiaM6g8'), 'assistant_id missing');
console.log('OK');
"
```
Expected: `OK`

- [ ] **Step 3: Commit**

```bash
git add .claude/skills/samsara-sales-intel.md
git commit -m "feat: add samsara-sales-intel skill"
```
