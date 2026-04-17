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
