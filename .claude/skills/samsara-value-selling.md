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
