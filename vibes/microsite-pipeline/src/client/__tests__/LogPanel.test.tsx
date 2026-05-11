import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import LogPanel from '../components/LogPanel';
import * as api from '../api';

jest.mock('../api', () => ({ getStatus: jest.fn(), getLogs: jest.fn() }));
const mockGetLogs = api.getLogs as jest.Mock;
const mockGetStatus = api.getStatus as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockGetStatus.mockResolvedValue({ job_id: 'j1', status: 'running', current_step: 'web_research', result_url: null, error: null });
  mockGetLogs.mockResolvedValue([]);
});
afterEach(() => jest.useRealTimers());

it('renders nothing when jobId is null', () => {
  const { container } = render(<LogPanel jobId={null} onClose={jest.fn()} />);
  expect(container.firstChild).toBeNull();
});

it('renders "Execution Log" header when jobId is set', async () => {
  render(<LogPanel jobId="j1" onClose={jest.fn()} />);
  await waitFor(() => expect(screen.getByText(/execution log/i)).toBeInTheDocument());
});

it('groups log entries by step', async () => {
  mockGetLogs.mockResolvedValue([
    { step: 'web_research', timestamp: '2026-05-11T10:00:01Z', message: 'Tavily search started', level: 'info' },
    { step: 'web_research', timestamp: '2026-05-11T10:00:03Z', message: 'Tavily returned 5 results', level: 'info' },
    { step: 'company_report', timestamp: '2026-05-11T10:00:05Z', message: 'Synthesizing report', level: 'info' },
  ]);
  render(<LogPanel jobId="j1" onClose={jest.fn()} />);
  await waitFor(() => screen.getByText('Tavily search started'));
  expect(screen.getByText('web_research')).toBeInTheDocument();
  expect(screen.getByText('company_report')).toBeInTheDocument();
  expect(screen.getByText('Tavily returned 5 results')).toBeInTheDocument();
});

it('renders download button', async () => {
  render(<LogPanel jobId="j1" onClose={jest.fn()} />);
  await waitFor(() => screen.getByText(/download/i));
  expect(screen.getByText(/download/i)).toBeInTheDocument();
});

it('calls onClose when ✕ is clicked', async () => {
  const onClose = jest.fn();
  render(<LogPanel jobId="j1" onClose={onClose} />);
  await waitFor(() => screen.getByText('✕'));
  screen.getByText('✕').click();
  expect(onClose).toHaveBeenCalled();
});
