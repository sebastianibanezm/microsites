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
