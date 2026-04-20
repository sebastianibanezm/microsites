jest.mock('airtable');
import Airtable from 'airtable';
import { createJob, updateJob, getJob } from '../pipeline/airtable-jobs';

const mockCreate = jest.fn();
const mockUpdate = jest.fn();
const mockSelect = jest.fn();
const mockFirstPage = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  (Airtable as unknown as jest.Mock).mockImplementation(() => ({
    base: () => () => ({
      create: mockCreate,
      update: mockUpdate,
      select: mockSelect,
    }),
  }));
  mockSelect.mockReturnValue({ firstPage: mockFirstPage });
});

it('createJob creates a record with pending status', async () => {
  mockCreate.mockResolvedValue([{ id: 'rec123', fields: {} }]);
  await createJob({ job_id: 'j1', account_name: 'Acme', exec_sponsor: 'Jane', callback_url: undefined });
  expect(mockCreate).toHaveBeenCalledWith(
    expect.arrayContaining([
      expect.objectContaining({ fields: expect.objectContaining({ job_id: 'j1', status: 'pending' }) }),
    ])
  );
});

it('updateJob patches the record by job_id', async () => {
  mockFirstPage.mockResolvedValue([{ id: 'rec123' }]);
  mockUpdate.mockResolvedValue([]);
  await updateJob('j1', { status: 'running', current_step: 'web_research' });
  expect(mockUpdate).toHaveBeenCalledWith(
    'rec123',
    { status: 'running', current_step: 'web_research' }
  );
});

it('getJob returns null for unknown job_id', async () => {
  mockFirstPage.mockResolvedValue([]);
  const result = await getJob('unknown');
  expect(result).toBeNull();
});

it('getJob returns the record fields for known job_id', async () => {
  mockFirstPage.mockResolvedValue([{ id: 'rec123', fields: { job_id: 'j1', status: 'running', current_step: 'web_research' } }]);
  const result = await getJob('j1');
  expect(result?.job_id).toBe('j1');
  expect(result?.status).toBe('running');
});
