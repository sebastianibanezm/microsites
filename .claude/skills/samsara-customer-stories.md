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
