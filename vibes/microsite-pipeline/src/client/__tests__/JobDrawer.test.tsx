import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import JobDrawer from '../components/JobDrawer';
import * as api from '../api';

jest.mock('../api', () => ({ getStatus: jest.fn(), getLogs: jest.fn() }));
const mockGetStatus = api.getStatus as jest.Mock;
const mockGetLogs = api.getLogs as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockGetLogs.mockResolvedValue([]);
  mockGetStatus.mockResolvedValue({
    job_id: 'j1', status: 'running', current_step: 'web_research', result_url: null, error: null,
  });
});
afterEach(() => jest.useRealTimers());

it('renders nothing when jobId is null', () => {
  const { container } = render(<JobDrawer jobId={null} onClose={jest.fn()} />);
  expect(container.firstChild).toBeNull();
});

it('renders all step names in order', async () => {
  render(<JobDrawer jobId="j1" onClose={jest.fn()} />);
  await waitFor(() => expect(mockGetLogs).toHaveBeenCalled());
  expect(screen.getByText('Account Plan Analysis')).toBeInTheDocument();
  expect(screen.getByText('Build Trigger')).toBeInTheDocument();
});

it('marks steps with success log as done (✓ icon)', async () => {
  mockGetLogs.mockResolvedValue([
    { step: 'web_research', timestamp: '2026-04-22T09:00:01Z', message: 'done', level: 'success' },
  ]);
  render(<JobDrawer jobId="j1" onClose={jest.fn()} />);
  await waitFor(() => screen.getByText('Web Research'));
  expect(screen.getAllByText('✓').length).toBeGreaterThan(0);
});

it('expands step log when header is clicked', async () => {
  mockGetLogs.mockResolvedValue([
    { step: 'web_research', timestamp: '2026-04-22T09:00:01Z', message: 'fetching data', level: 'info' },
  ]);
  render(<JobDrawer jobId="j1" onClose={jest.fn()} />);
  await waitFor(() => screen.getByText('Web Research'));
  fireEvent.click(screen.getByText('Web Research'));
  expect(screen.getByText('fetching data')).toBeInTheDocument();
});

it('shows View Microsite link when completed with result_url', async () => {
  mockGetStatus.mockResolvedValue({
    job_id: 'j1', status: 'completed', current_step: null, result_url: 'https://staging.example.com', error: null,
  });
  render(<JobDrawer jobId="j1" onClose={jest.fn()} />);
  await waitFor(() => screen.getByText(/view microsite/i));
  expect(screen.getByRole('link', { name: /view microsite/i })).toHaveAttribute('href', 'https://staging.example.com');
});

it('calls onClose when ✕ is clicked', async () => {
  const onClose = jest.fn();
  render(<JobDrawer jobId="j1" onClose={onClose} />);
  await waitFor(() => screen.getByText('✕'));
  fireEvent.click(screen.getByText('✕'));
  expect(onClose).toHaveBeenCalled();
});

it('calls onToggleLogs when "Logs →" button is clicked', async () => {
  const onToggleLogs = jest.fn();
  render(<JobDrawer jobId="j1" onClose={jest.fn()} onToggleLogs={onToggleLogs} logsOpen={false} />);
  await waitFor(() => screen.getByText(/logs/i));
  fireEvent.click(screen.getByText(/logs/i));
  expect(onToggleLogs).toHaveBeenCalled();
});
