import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { mockClient } from 'aws-sdk-client-mock';

const s3Mock = mockClient(S3Client);

// pdf-parse must be mocked at module level
jest.mock('pdf-parse', () => jest.fn());
import pdfParse from 'pdf-parse';
const mockPdfParse = pdfParse as jest.MockedFunction<typeof pdfParse>;

// Import AFTER mocks are set up
import { extractPdfText } from '../src/pdf-extractor';

beforeEach(() => {
  s3Mock.reset();
  jest.clearAllMocks();
});

describe('extractPdfText', () => {
  it('downloads PDF from S3 and extracts text', async () => {
    const pdfBuffer = Buffer.from('%PDF-1.4 test content');
    s3Mock.on(GetObjectCommand).resolves({
      Body: {
        transformToByteArray: async () => new Uint8Array(pdfBuffer),
      } as any,
    });
    mockPdfParse.mockResolvedValue({ text: 'Account Plan for ACME Corp' } as any);

    const result = await extractPdfText('my-bucket', 'uploads/job1/plan.pdf');
    expect(result.text).toContain('Account Plan');
    expect(result.warning).toBeUndefined();
  });

  it('returns empty text with warning when PDF parsing fails', async () => {
    const pdfBuffer = Buffer.from('%PDF-1.4 encrypted');
    s3Mock.on(GetObjectCommand).resolves({
      Body: {
        transformToByteArray: async () => new Uint8Array(pdfBuffer),
      } as any,
    });
    mockPdfParse.mockRejectedValue(new Error('PDF is encrypted and cannot be parsed'));

    const result = await extractPdfText('my-bucket', 'uploads/job1/plan.pdf');
    expect(result.text).toBe('');
    expect(result.warning).toMatch(/encrypted/i);
  });

  it('throws when S3 download fails', async () => {
    s3Mock.on(GetObjectCommand).rejects(new Error('S3 access denied'));
    await expect(extractPdfText('my-bucket', 'uploads/job1/plan.pdf')).rejects.toThrow('S3 access denied');
  });
});
