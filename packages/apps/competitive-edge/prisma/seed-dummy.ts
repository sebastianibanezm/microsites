import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

async function main() {
  const geotab = await prisma.competitor.findUnique({ where: { website: 'geotab.com' } })
  if (!geotab) throw new Error('Geotab not found — run the main seed first')

  await prisma.article.upsert({
    where: { url: 'https://geotab.com/blog/predictive-maintenance-europe-2026' },
    update: {},
    create: {
      competitorId: geotab.id,
      title: 'Geotab Expands AI-Powered Predictive Maintenance to European Fleet Operators',
      url: 'https://geotab.com/blog/predictive-maintenance-europe-2026',
      summary: "Geotab announced the expansion of its AI-driven predictive maintenance suite to European markets, targeting mid-size fleet operators with 50–500 vehicles. The company claims a 34% reduction in unplanned downtime for early adopters in the North American pilot.",
      fullContent: `## Geotab Expands AI-Powered Predictive Maintenance to European Fleet Operators

Geotab, the global leader in connected transportation technology, announced the rollout of its **MyGeotab AI Maintenance Suite** to fleet operators across the EU and UK. The expansion follows a successful 18-month pilot with over 200 North American fleets.

### What Changed

The company is positioning this as a direct response to growing demand from logistics operators managing mixed fleets across multiple countries. Key capabilities include:

- **Fault code prediction** up to 7 days in advance across 4,000+ vehicle makes/models
- **Driver behavior scoring** integrated with maintenance risk models
- **Real-time alerts** pushed to fleet managers via mobile and web

### Competitive Positioning

Geotab is leaning hard into its **open platform** narrative — emphasizing integrations with existing shop management software (Decisiv, Dossier, FleetSoft) as a differentiator against closed ecosystems.

> "We are not asking fleets to rip and replace. We connect to what they already have." — Charlotte Argue, VP of Data Science, Geotab

### Market Implications

This move directly challenges Samsara's predictive maintenance GA (released 2023) and positions Geotab as the enterprise-grade alternative for European fleets where Samsara has lighter penetration.

| Capability | Geotab | Samsara |
|---|---|---|
| Vehicle coverage | 4,000+ makes/models | 500+ makes/models |
| Prediction window | 7 days | 14 days |
| Open integrations | 200+ | 400+ |
| European presence | Strong | Growing |

### Key Takeaway for Samsara AEs

When prospects bring up Geotab's broader vehicle coverage, counter with Samsara's longer prediction window and deeper integration ecosystem. Geotab's open-platform pitch is a sign they're playing defense — our unified platform story closes the "integration tax" argument.`,
      tags: JSON.stringify(['ai', 'predictive-maintenance', 'europe', 'fleet-management', 'expansion']),
      publishedAt: new Date('2026-04-15T09:00:00Z'),
      source: 'tavily',
    },
  })

  console.log('Dummy Geotab article inserted')
}

main().catch(console.error).finally(() => prisma.$disconnect())
