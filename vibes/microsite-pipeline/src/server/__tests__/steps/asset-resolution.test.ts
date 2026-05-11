import { runHeroImage } from '../../pipeline/steps/hero-image';
import { runExecQuote } from '../../pipeline/steps/exec-quote';
import { runCustomerQuote } from '../../pipeline/steps/customer-quote';
import { runCaseStudies } from '../../pipeline/steps/case-studies';

jest.mock('@samsara-microsite/shared', () => ({
  getHeroImage: jest.fn().mockResolvedValue({ contentful_id: 'hero-1' }),
  getExecutiveQuotes: jest.fn().mockResolvedValue([
    { theme: 'Safety', quote_text: 'Great safety quote', contentful_id: 'eq-1' },
  ]),
  getQuotes: jest.fn().mockResolvedValue([
    { industry: 'Logistics', segment: 'Enterprise', entry_id_prod: 'q-1', account: 'BigCo', quote: 'Great product' },
  ]),
  getCaseStudies: jest.fn().mockResolvedValue([
    { contentful_id_image: 'cs-img-1', contentful_id_logo: 'cs-logo-1', contentful_id_logo_hover: 'cs-hover-1', title: 'BigCo Case Study', text: 'They saved money' },
  ]),
}));

jest.mock('@anthropic-ai/sdk', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    messages: {
      create: jest.fn().mockResolvedValue({ content: [{ text: '1' }] }),
    },
  })),
}));

const ctx: any = {
  job_id: 'j1', account_name: 'Acme', exec_sponsor: 'Jane',
  pdf_path: '', logo_path: '',
  company_report: {
    account_name: 'Acme',
    industry: 'Logistics',
    segment: 'Enterprise',
    language: 'en-US',
    exec_sponsor: { name: 'Jane Smith', title: 'VP Operations' },
  },
};

const noop = () => {};

it('runHeroImage returns hero_image_contentful_id', async () => {
  const result = await runHeroImage(ctx, noop);
  expect(result.hero_image_contentful_id).toBe('hero-1');
});

it('runExecQuote returns exec_quote with text and contentful_id', async () => {
  const result = await runExecQuote(ctx, noop);
  expect(result.exec_quote).toBeDefined();
  expect(result.exec_quote!.text).toBeTruthy();
  expect(result.exec_quote!.contentful_id).toBeTruthy();
});

it('runCustomerQuote returns customer_quote_contentful_id', async () => {
  const result = await runCustomerQuote(ctx, noop);
  expect(result.customer_quote_contentful_id).toBeTruthy();
});

it('runCaseStudies returns case_studies array', async () => {
  const result = await runCaseStudies(ctx, noop);
  expect(Array.isArray(result.case_studies)).toBe(true);
});
