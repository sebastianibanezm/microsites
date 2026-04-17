import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

const competitors = [
  { name: 'Motive',           website: 'motive.com' },
  { name: 'Geotab',           website: 'geotab.com' },
  { name: 'Verizon Connect',  website: 'verizonconnect.com' },
  { name: 'Lytx',             website: 'lytx.com' },
  { name: 'Omnitracs',        website: 'omnitracs.com' },
  { name: 'Platform Science', website: 'platformscience.com' },
  { name: 'Teletrac Navman',  website: 'teletracnavman.com' },
  { name: 'Trimble Fleet',    website: 'trimble.com' },
  { name: 'Zonar Systems',    website: 'zonarsystems.com' },
  { name: 'Azuga',            website: 'azuga.com' },
]

async function main() {
  for (const c of competitors) {
    await prisma.competitor.upsert({
      where: { website: c.website },
      update: {},
      create: c,
    })
  }
  console.log(`Seeded ${competitors.length} competitors`)
}

main().catch(console.error).finally(() => prisma.$disconnect())
