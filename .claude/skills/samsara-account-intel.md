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
