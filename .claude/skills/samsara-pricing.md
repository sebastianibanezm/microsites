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
