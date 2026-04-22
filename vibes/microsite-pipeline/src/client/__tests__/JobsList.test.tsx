import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import JobsList from '../components/JobsList';
import * as api from '../api';

jest.mock('../api', () => ({ getStatus: jest.fn() }));
const mockGetStatus = api.getStatus as jest.Mock;

const running = (jobId: string): api.JobStatus => ({
  job_id: jobId, status: 'running', current_step: 'web_research', result_url: null, error: null,
});
const completed = (jobId: string): api.JobStatus => ({
  job_id: jobId, status: 'completed', current_step: null, result_url: 'https://example.com', error: null,
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

it('renders nothing when no jobs', () => {
  const { container } = render(
    <JobsList jobIds={[]} accountNames={{}} selectedJobId={null} onSelect={jest.fn()} />
  );
  expect(container.firstChild).toBeNull();
});

it('renders account name for a job', async () => {
  mockGetStatus.mockResolvedValue(running('j1'));
  render(
    <JobsList jobIds={['j1']} accountNames={{ j1: 'Acme Corp' }} selectedJobId={null} onSelect={jest.fn()} />
  );
  expect(await screen.findByText('Acme Corp')).toBeInTheDocument();
});

it('polls running jobs every 3 seconds', async () => {
  mockGetStatus.mockResolvedValue(running('j1'));
  render(<JobsList jobIds={['j1']} accountNames={{ j1: 'Acme' }} selectedJobId={null} onSelect={jest.fn()} />);
  await act(async () => { jest.advanceTimersByTime(6000); });
  expect(mockGetStatus.mock.calls.length).toBeGreaterThanOrEqual(2);
});

it('stops polling when job reaches completed', async () => {
  mockGetStatus
    .mockResolvedValueOnce(running('j1'))
    .mockResolvedValue(completed('j1'));
  render(<JobsList jobIds={['j1']} accountNames={{ j1: 'Acme' }} selectedJobId={null} onSelect={jest.fn()} />);
  await act(async () => { jest.advanceTimersByTime(9000); });
  const callCount = mockGetStatus.mock.calls.length;
  await act(async () => { jest.advanceTimersByTime(6000); });
  expect(mockGetStatus.mock.calls.length).toBe(callCount);
});
