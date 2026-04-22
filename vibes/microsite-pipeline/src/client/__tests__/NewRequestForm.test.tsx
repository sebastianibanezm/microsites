import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import NewRequestForm from '../components/NewRequestForm';
import * as api from '../api';

jest.mock('../api', () => ({ runJob: jest.fn() }));
const mockRunJob = api.runJob as jest.Mock;

function renderForm(onJobCreated = jest.fn()) {
  return render(<NewRequestForm onJobCreated={onJobCreated} />);
}

beforeEach(() => jest.clearAllMocks());

it('renders all four fields', () => {
  renderForm();
  expect(screen.getByPlaceholderText(/acme corp/i)).toBeInTheDocument();
  expect(screen.getByPlaceholderText(/jane doe/i)).toBeInTheDocument();
  expect(screen.getByText(/account plan/i)).toBeInTheDocument();
  expect(screen.getByText(/logo/i)).toBeInTheDocument();
});

it('shows error when account_name is missing', async () => {
  renderForm();
  fireEvent.click(screen.getByRole('button', { name: /run pipeline/i }));
  expect(await screen.findByText(/account name is required/i)).toBeInTheDocument();
  expect(mockRunJob).not.toHaveBeenCalled();
});

it('shows error when exec_sponsor is missing', async () => {
  renderForm();
  await userEvent.type(screen.getByPlaceholderText(/acme corp/i), 'Acme');
  fireEvent.click(screen.getByRole('button', { name: /run pipeline/i }));
  expect(await screen.findByText(/exec sponsor is required/i)).toBeInTheDocument();
  expect(mockRunJob).not.toHaveBeenCalled();
});

it('calls onJobCreated with job_id on successful submit', async () => {
  mockRunJob.mockResolvedValue({ job_id: 'j-new' });
  const onJobCreated = jest.fn();
  renderForm(onJobCreated);

  await userEvent.type(screen.getByPlaceholderText(/acme corp/i), 'Acme');
  await userEvent.type(screen.getByPlaceholderText(/jane doe/i), 'Jane');

  const pdfInput = document.querySelector('input[accept=".pdf"]') as HTMLInputElement;
  const logoInput = document.querySelector('input[accept="image/*"]') as HTMLInputElement;
  Object.defineProperty(pdfInput, 'files', { value: [new File(['%PDF'], 'plan.pdf', { type: 'application/pdf' })] });
  Object.defineProperty(logoInput, 'files', { value: [new File(['PNG'], 'logo.png', { type: 'image/png' })] });
  fireEvent.change(pdfInput);
  fireEvent.change(logoInput);

  fireEvent.click(screen.getByRole('button', { name: /run pipeline/i }));
  await waitFor(() => expect(onJobCreated).toHaveBeenCalledWith('j-new', 'Acme'));
});

it('shows server error when runJob throws', async () => {
  mockRunJob.mockRejectedValue(new Error('server error'));
  renderForm();
  await userEvent.type(screen.getByPlaceholderText(/acme corp/i), 'Acme');
  await userEvent.type(screen.getByPlaceholderText(/jane doe/i), 'Jane');

  const pdfInput = document.querySelector('input[accept=".pdf"]') as HTMLInputElement;
  const logoInput = document.querySelector('input[accept="image/*"]') as HTMLInputElement;
  Object.defineProperty(pdfInput, 'files', { value: [new File(['%PDF'], 'plan.pdf', { type: 'application/pdf' })] });
  Object.defineProperty(logoInput, 'files', { value: [new File(['PNG'], 'logo.png', { type: 'image/png' })] });
  fireEvent.change(pdfInput);
  fireEvent.change(logoInput);

  fireEvent.click(screen.getByRole('button', { name: /run pipeline/i }));
  expect(await screen.findByText(/server error/i)).toBeInTheDocument();
});
