# SamsaraGPT Skills — Design Spec

**Date:** 2026-04-16
**Status:** Approved

---

## Overview

Seven project-local Claude Code skills that wrap SamsaraGPT OpenAI Assistants, each targeting a specific knowledge domain. Skills use prompt-enrichment (Option B): each skill knows its assistant ID, gathers the right context from the user before calling, and constructs a targeted query. This produces significantly better results than passing raw user input directly to the assistant.

---

## Architecture

### Location

Skills live in `.claude/skills/` at the project root. They are project-local — available only in this repo, not globally.

```
.claude/
└── skills/
    ├── samsara-account-intel.md
    ├── samsara-pricing.md
    ├── samsara-hr.md
    ├── samsara-customer-stories.md
    ├── samsara-value-selling.md
    ├── samsara-support-kb.md
    └── samsara-sales-intel.md
```

### Invocation

Invoked via `/skill-name` or the Skill tool. Claude auto-invokes based on the `description` frontmatter field, which acts as the routing signal.

### Dependency

All skills call `ask_samsaragpt` from the SamsaraGPT MCP server (`packages/mcp/dist/index.js`), registered in `.mcp.json`. The MCP handles thread state, polling, and error handling. Skills are pure orchestration — no API calls of their own.

---

## Skill Anatomy

Each skill file:

```markdown
---
name: samsara-<domain>
description: "Routing signal — when to auto-invoke. Includes trigger phrases and what it does NOT cover."
---

# [Skill Title]

[Purpose: what this assistant knows and when to use it]

## Before calling the assistant
[What to gather from the user: required fields, optional context]

## How to call it
assistant_id: <id>
[How to construct the message from gathered context]

## Example queries
[3–5 example prompts showing the range of questions it handles]
```

---

## The 7 Skills

### 1. `samsara-account-intel`

**Assistant:** SamsaraGPT - Sales Ops Support
**Assistant ID:** `asst_lizFbmJKM3CFkiia8h63MiFg`
**Knowledge:** Salesforce data (via Slack shortcuts), DE/SOS deal enablement folder, Samsara product/enablement docs

**Routing description:** When the user wants a deep-dive profile of a specific named account — who the contacts are, what products they use, renewal timeline, account history, risks, or escalations. The account is the subject. Not for competitive positioning, objection handling, or general pricing. Not for "what opportunities exist across all accounts" — that's samsara-sales-intel.

**Context to gather before calling:**
- Account name (required)
- Salesforce Account ID (optional but improves results)
- What specifically they want: full profile, contacts, pipeline, recent activity, support history, etc.

**Example queries:**
- "Give me a summary of Smith Transportation: exec contacts, renewal timeline, open opps."
- "What products has NRC Environmental purchased, and who are their power users?"
- "Find all active opportunities and key blockers for Republic Services."
- "Show expansion trends for DHL over the past 3 years."

---

### 2. `samsara-pricing`

**Assistant:** PricingTierGPT
**Assistant ID:** `asst_HR9hl7Z1axi1BOazbbvFbNHt`
**Knowledge:** FY25 & FY26 North America pricing playbooks (Sales Playbook 1, Sales Playbook 2, NA Sales Playbook)

**Routing description:** When the user asks about Samsara product pricing, tiers, SKUs, add-ons, licensing, FY25 vs FY26 changes, discounts, or upgrade paths. North America only — if the user asks about EMEA/EU pricing, the assistant will state it is not yet available. Not for competitive pricing comparisons (use samsara-sales-intel).

**Context to gather before calling:**
- Fiscal year (FY25 or FY26)
- Region (NA assumed; note EU not available)
- Product or SKU (e.g., VG, AT11X, specific module)
- What they need: base price, add-ons, comparison, discount eligibility

**Example queries:**
- "How does VG tiered pricing change from FY25 to FY26?"
- "What's the FY26 pricing for the AT11X Asset Tag and add-on modules?"
- "Who qualifies for the public sector discount? Is it combinable with other offers?"
- "Give me a cheat sheet on FY26 tier differences for fleet management products."

---

### 3. `samsara-hr`

**Assistant:** Samsara - General HR
**Assistant ID:** `asst_o4xV2nh4cpW9RbcBba058Wyw`
**Knowledge:** Samsara People Zendesk documentation — benefits, leave policies, compensation guidelines, HR processes, location-specific policies

**Routing description:** When the user asks about HR policies, employee benefits, leave (parental, bereavement, sick, disability), payroll, holiday calendars, or HR processes at Samsara. Answers are region-specific — always include the employee's location. Not for recruiting or headcount questions.

**Context to gather before calling:**
- Employee location/region (required for accurate policy)
- Specific topic: leave type, benefit, process, form, or policy name
- Whether they need steps, eligibility, links, or forms

**Example queries:**
- "What steps should a US employee take to request short-term disability?"
- "I'm based in Germany — explain the parental leave benefit and how to apply."
- "Link me to the FY27 US holiday calendar."
- "What's the Taiwan overtime policy?"

---

### 4. `samsara-customer-stories`

**Assistant:** SamsaraGPT - Customer Story Expert
**Assistant ID:** `asst_QmIiMfXMTHAJupsQzqRJAYl1`
**Knowledge:** Samsara customer story files, case studies, success stories

**Routing description:** When the user needs named customer case studies, real customer quotes, or specific success stories — for marketing, sales collateral, or exec comms. The answer should reference real customers by name or industry. Not for general value frameworks or hypothetical ROI talking points — use samsara-value-selling for that.

**Context to gather before calling:**
- What they're using it for (sales deck, campaign, exec brief)
- Filter criteria: industry, use case, outcome metric, product, region
- Format needed: summary, pull-quote, soundbite, full case study

**Example queries:**
- "Find a site visibility customer story with hard ROI metrics in manufacturing."
- "I need a safety improvement case study from a city fleet customer."
- "Which food distributors cut insurance premiums using Samsara?"
- "Give me 3 customer quotes about AI dash cam ROI for a sales deck."

---

### 5. `samsara-value-selling`

**Assistant:** SamsaraGPT - Generic
**Assistant ID:** `asst_QFrP89WhB312pAgFyocLzKXk`
**Knowledge:** Connected Operations Value Framework (CVF), competitor analysis, Samsara product portfolio, industry-specific value messaging, Beyond25 conference content

**Routing description:** When the user wants general value frameworks, CVF goals, value/outcome metrics, ROI talking points, or business case building — without referencing a specific named customer. The answer is hypothetical or framework-based. Not for named customer stories (use samsara-customer-stories), specific account data (use samsara-account-intel), or pricing (use samsara-pricing).

**Context to gather before calling:**
- Industry/vertical (e.g., construction, public sector, food distribution)
- Persona (e.g., Ops leader, Safety Director, IT manager)
- Goal or outcome (e.g., reduce downtime, improve safety scores, cut fuel costs)
- What format: talking points, metrics list, business case framework

**Example queries:**
- "Show value and outcome metrics for reducing roadside breakdowns in construction fleets."
- "What CVF goals are most relevant to a public sector IT manager evaluating Site Gateways?"
- "What KPIs prove success for a beverage distributor using Route Optimization?"
- "Build a value talking track for a Safety Director in waste management."

---

### 6. `samsara-support-kb`

**Assistant:** SamsaraGPT - Support
**Assistant ID:** `asst_RObYdsuZ5ggklER4N93muPA6`
**Knowledge:** kb.samsara.com — product support articles, how-to guides, troubleshooting, hardware setup

**Routing description:** When the user needs product support information — how-to guides, troubleshooting steps, hardware setup, configuration, or best practices from the Samsara knowledge base. Not for pricing, HR, or account data.

**Context to gather before calling:**
- Product or hardware model (e.g., VG, AG15, Environmental Monitor)
- The specific issue or question
- Whether they need steps, links to articles, or "what to check if..." diagnosis

**Example queries:**
- "How do I connect an Environmental Monitor to a Powered Asset Gateway?"
- "What causes a VG not to come online after install, and how do I troubleshoot?"
- "Step-by-step: configure geofence alerts on the AG15."

---

### 7. `samsara-sales-intel`

**Assistant:** 4.5 SamsaraGPT
**Assistant ID:** `asst_lAuBrgSR6ywPHf4mPfiaM6g8`
**Knowledge:** Showpad (sales enablement content), Crayon (competitive intelligence — competitor tracking, battle cards, win/loss), Gong call data (via Slack shortcuts), Salesforce opportunity data

**Routing description:** When the user needs competitive intelligence, battle cards, objection handling, win/loss trends, Gong call summaries, sales enablement content, or persona-specific pitch guidance. The deal and competitive research assistant — the question is about how to sell, not about a specific account's profile. Not for specific account deep-dives (use samsara-account-intel) or pricing (use samsara-pricing).

**Context to gather before calling:**
- Competitor name, scenario, or vertical (for competitive questions)
- Persona or deal stage (for enablement questions)
- Preferred format: summary table, battlecard bullets, talking points, call summary
- Gong call ID or Salesforce opportunity ID if referencing specific data

**Example queries:**
- "How do we differentiate against GoMotive in long-haul trucking?"
- "Summarize recent expansion trends in school transportation vertical."
- "List top 3 objections for AI dash cams and strong rebuttals for each."
- "Pull the summary from Gong call [ID] and highlight key objections."

---

## Out of Scope

- EMEA/EU pricing (PricingTierGPT does not have it yet)
- HR recruiting or headcount planning
- Finance, legal, or procurement workflows
- Creating or modifying OpenAI assistants
- Real-time web search (none of these assistants have internet access)
