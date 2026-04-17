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
