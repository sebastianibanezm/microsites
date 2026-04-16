// Module-level mutable mock state — reassigned per test in beforeEach
let mockEachPage: jest.Mock;
let mockCreate: jest.Mock;
let mockUpdate: jest.Mock;

// Stable factory references that close over the module-level mocks
const mockTableFn = jest.fn();

jest.mock('airtable', () =>
  jest.fn().mockImplementation(() => ({
    base: jest.fn(() => mockTableFn),
  }))
);

jest.mock('../secrets', () => ({
  getSecret: jest.fn().mockResolvedValue({ api_key: 'patTEST', base_id: 'appTEST123' }),
}));

// Import after mocks are established — the singleton will be initialized on first call
import {
  getImageBank,
  getQuotes,
  getCaseStudies,
  getHeroImage,
  getExecutiveQuotes,
  getSectionTemplates,
  createRequest,
  updateRequest,
  _resetClient,
} from '../airtable-client';

beforeEach(() => {
  _resetClient();
  mockEachPage = jest.fn();
  mockCreate = jest.fn();
  mockUpdate = jest.fn();

  mockTableFn.mockReturnValue({
    select: jest.fn(() => ({ eachPage: mockEachPage })),
    create: mockCreate,
    update: mockUpdate,
  });
});

function setupEachPage(records: Array<{ id: string; fields: Record<string, unknown> }>) {
  mockEachPage.mockImplementation((pageFn: Function, doneFn: Function) => {
    pageFn(records, () => {});
    doneFn(null);
  });
}

describe('getImageBank', () => {
  it('filters out records missing contentful_id and sorts by specificity desc', async () => {
    setupEachPage([
      { id: 'rec1', fields: { contentful_id: 'cid1', name: 'A', description: '', in_depth_description: '', batch: '', specificity: 3, tags: [] } },
      { id: 'rec2', fields: { contentful_id: '', name: 'B', description: '', in_depth_description: '', batch: '', specificity: 9, tags: [] } },
      { id: 'rec3', fields: { contentful_id: 'cid3', name: 'C', description: '', in_depth_description: '', batch: '', specificity: 7, tags: [] } },
    ]);

    const result = await getImageBank();

    expect(result).toHaveLength(2);
    expect(result.map((r) => r.airtable_record_id)).not.toContain('rec2');
    expect(result.find((r) => r.airtable_record_id === 'rec1')?.specificity).toBe(3);
    expect(result.find((r) => r.airtable_record_id === 'rec3')?.specificity).toBe(7);
  });

  it('fetchAll accumulates records across multiple pages', async () => {
    // Simulate two pages of results
    mockEachPage.mockImplementation((pageFn: Function, doneFn: Function) => {
      pageFn([
        { id: 'r1', fields: { name: 'A', description: '', in_depth_description: '', contentful_id: 'cft1', batch: '', specificity: 1, tags: [] } },
      ], () => {});
      pageFn([
        { id: 'r2', fields: { name: 'B', description: '', in_depth_description: '', contentful_id: 'cft2', batch: '', specificity: 2, tags: [] } },
      ], () => {});
      doneFn(null);
    });
    const results = await getImageBank();
    expect(results).toHaveLength(2);
  });

  it('getImageBank propagates eachPage errors', async () => {
    mockEachPage.mockImplementation((_pageFn: Function, doneFn: Function) => {
      doneFn(new Error('Airtable rate limit'));
    });
    await expect(getImageBank()).rejects.toThrow('Airtable rate limit');
  });
});

describe('getQuotes', () => {
  it('filters out records with empty contentful_id', async () => {
    setupEachPage([
      { id: 'q1', fields: { contentful_id: 'cid1', quote_text: 'Hello', company: 'Acme', industry: 'Tech', segment: 'ENT', country: 'US' } },
      { id: 'q2', fields: { contentful_id: '', quote_text: 'World', company: 'Corp', industry: 'Mfg', segment: 'SMB', country: 'CA' } },
    ]);

    const result = await getQuotes();

    expect(result).toHaveLength(1);
    expect(result[0].airtable_record_id).toBe('q1');
    expect(result[0].quote_text).toBe('Hello');
    expect(result[0].contentful_id).toBe('cid1');
  });
});

describe('getCaseStudies', () => {
  it('filters out records missing any of the three contentful IDs', async () => {
    setupEachPage([
      {
        id: 'cs1',
        fields: {
          contentful_id_image: 'img1',
          contentful_id_logo: 'logo1',
          contentful_id_logo_hover: 'hover1',
          company: 'Acme',
          metric_title: 'Uptime',
          metric_value: '99%',
          url: 'https://example.com',
          industry: 'Tech',
          segment: 'ENT',
        },
      },
      {
        id: 'cs2',
        fields: {
          contentful_id_image: 'img2',
          contentful_id_logo: '',
          contentful_id_logo_hover: 'hover2',
          company: 'Corp',
          metric_title: 'Speed',
          metric_value: '10x',
          url: 'https://corp.com',
          industry: 'Mfg',
          segment: 'SMB',
        },
      },
    ]);

    const result = await getCaseStudies();

    expect(result).toHaveLength(1);
    expect(result[0].airtable_record_id).toBe('cs1');
  });
});

describe('getHeroImage', () => {
  it('returns matching record by industry and language', async () => {
    setupEachPage([
      { id: 'h1', fields: { industry: 'Tech', language: 'en', contentful_id: 'hero_cid' } },
    ]);

    const result = await getHeroImage('Tech', 'en');

    expect(result).not.toBeNull();
    expect(result!.industry).toBe('Tech');
    expect(result!.language).toBe('en');
    expect(result!.contentful_id).toBe('hero_cid');
  });

  it('returns null when no matching record found', async () => {
    setupEachPage([]);

    const result = await getHeroImage('Unknown', 'fr');

    expect(result).toBeNull();
  });
});

describe('getExecutiveQuotes', () => {
  it('returns all records mapped correctly', async () => {
    setupEachPage([
      { id: 'eq1', fields: { name: 'Jane Doe', title: 'CEO', theme: 'growth', quote_text: 'We grow.' } },
      { id: 'eq2', fields: { name: 'John Smith', title: 'CTO', theme: 'innovation', quote_text: 'We innovate.' } },
    ]);

    const result = await getExecutiveQuotes();

    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({ name: 'Jane Doe', theme: 'growth', quote_text: 'We grow.' });
    expect(result[1]).toEqual({ name: 'John Smith', theme: 'innovation', quote_text: 'We innovate.' });
  });
});

describe('getSectionTemplates', () => {
  it('returns json_schema as raw string and maps airtable_record_id', async () => {
    setupEachPage([
      {
        id: 'st1',
        fields: {
          section_name: 'Hero',
          order: 1,
          copy_instructions: 'Write copy',
          writing_guidelines: 'Be concise',
          json_schema: '{"type":"object","properties":{}}',
          modular_row_id_staging: 'row_stg1',
          modular_row_id_production: 'row_prod1',
        },
      },
    ]);

    const result = await getSectionTemplates();

    expect(result).toHaveLength(1);
    expect(result[0].airtable_record_id).toBe('st1');
    expect(result[0].json_schema).toBe('{"type":"object","properties":{}}');
    expect(result[0].section_name).toBe('Hero');
    expect(result[0].modular_row_id_staging).toBe('row_stg1');
    expect(result[0].modular_row_id_production).toBe('row_prod1');
  });

  it('keeps invalid JSON in json_schema as-is without throwing', async () => {
    setupEachPage([
      {
        id: 'st2',
        fields: {
          section_name: 'Bad',
          order: 2,
          copy_instructions: '',
          writing_guidelines: '',
          json_schema: 'not-valid-json',
          modular_row_id_staging: '',
          modular_row_id_production: '',
        },
      },
    ]);

    const result = await getSectionTemplates();
    expect(result[0].json_schema).toBe('not-valid-json');
  });
});

describe('createRequest', () => {
  it('calls create with correct fields and returns the new record ID', async () => {
    mockCreate.mockImplementation((_records: any, cb: Function) => {
      cb(null, [{ id: 'rec_new' }]);
    });

    const id = await createRequest({
      account_name: 'Acme Corp',
      requester_slack_id: 'U123',
      status: 'building',
      created_at: '2026-04-16T00:00:00Z',
      job_id: 'job_abc',
    });

    expect(id).toBe('rec_new');
    expect(mockCreate).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          fields: expect.objectContaining({
            account_name: 'Acme Corp',
            requester_slack_id: 'U123',
            status: 'building',
            job_id: 'job_abc',
          }),
        }),
      ],
      expect.any(Function)
    );
  });
});

describe('updateRequest', () => {
  it('calls update with the correct recordId and fields', async () => {
    mockUpdate.mockImplementation((_records: any, cb: Function) => {
      cb(null);
    });

    await updateRequest('rec_existing', { status: 'complete', staging_url: 'https://staging.example.com' });

    expect(mockUpdate).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          id: 'rec_existing',
          fields: expect.objectContaining({ status: 'complete', staging_url: 'https://staging.example.com' }),
        }),
      ],
      expect.any(Function)
    );
  });
});
