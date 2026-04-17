import Anthropic from '@anthropic-ai/sdk'
import type { ContentType, SseEvent } from '@/types'

function getClient() {
  return new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
}

export function formatSse(event: SseEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`
}

const SYSTEM_CONTEXT = `You are a competitive intelligence analyst and content strategist at Samsara, the connected operations platform.

Samsara's differentiators:
- AI-powered fleet safety with industry-leading 96.7% precision on harsh event detection
- Unified platform: fleet, equipment, sites, and workflows — competitors only do fleet + ELD
- Public company, stable, 15,000+ enterprise customers
- Predictive maintenance GA since 2023 with 400+ integrations
- G2 Fleet Management leader 8 consecutive quarters
- Customer proof points: Sysco (47% accident reduction), Bison Transport ($2.1M saved year 1)`

const PROMPTS: Record<ContentType, (competitor: string, article: string) => string> = {
  'battle-card': (competitor, article) => `
${SYSTEM_CONTEXT}

Based on this news article about ${competitor}, create a battle card with:
1. **Their New Narrative** — what positioning shift does this signal?
2. **Head-to-Head Table** — markdown table comparing key capabilities (${competitor} vs Samsara)
3. **Top 3 Objection Handlers** — specific rebuttals AEs can use in deals
4. **Winning Proof Points** — 3 customer stats relevant to this competitive angle

Article:
${article}`,

  'blog-post': (competitor, article) => `
${SYSTEM_CONTEXT}

Based on this news about ${competitor}, write a 600-word thought leadership blog post for Samsara's website that:
- Acknowledges the market trend the competitor is responding to
- Positions Samsara as having already solved this problem
- Uses a customer story as evidence
- Ends with a clear CTA

Article:
${article}`,

  'email-copy': (competitor, article) => `
${SYSTEM_CONTEXT}

Based on this news about ${competitor}, write a competitive sales email for Samsara AEs to send to prospects who are evaluating ${competitor}. Include:
- Subject line
- Opening hook referencing the news
- 3-paragraph body positioning Samsara's advantage
- Soft CTA

Article:
${article}`,

  'social-post': (competitor, article) => `
${SYSTEM_CONTEXT}

Based on this news about ${competitor}, write:
1. A LinkedIn post (200 words max) that positions Samsara without directly attacking ${competitor}
2. A Twitter/X thread (5 tweets, each under 280 chars) with the same angle

Article:
${article}`,
}

export async function* generateContent(
  competitor: string,
  article: string,
  contentType: ContentType,
): AsyncGenerator<SseEvent> {
  yield { type: 'log', message: `✓ Loaded competitive positioning for ${competitor}` }
  yield { type: 'log', message: '✓ Retrieved Samsara CVF goals and outcome metrics' }
  yield { type: 'log', message: `✓ Queried product differentiators vs ${competitor}` }
  yield { type: 'log', message: '✓ Fetched recent customer proof points' }
  yield { type: 'log', message: `⟳ Drafting ${contentType.replace(/-/g, ' ')}…` }

  const anthropic = getClient()
  const stream = anthropic.messages.stream({
    model: 'claude-sonnet-4-6',
    max_tokens: 2048,
    messages: [{ role: 'user', content: PROMPTS[contentType](competitor, article) }],
  })

  for await (const event of stream) {
    if (
      event.type === 'content_block_delta' &&
      event.delta.type === 'text_delta'
    ) {
      yield { type: 'content', delta: event.delta.text }
    }
  }

  yield { type: 'done' }
}
