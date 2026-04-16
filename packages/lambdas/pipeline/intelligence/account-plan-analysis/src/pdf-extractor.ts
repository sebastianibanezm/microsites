import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import pdfParse from 'pdf-parse';

const s3 = new S3Client({});

export interface PdfExtractionResult {
  text: string;
  warning?: string;
}

export async function extractPdfText(bucket: string, key: string): Promise<PdfExtractionResult> {
  const response = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));

  if (!response.Body) throw new Error(`S3 object ${key} has no body`);

  const bytes = await (response.Body as { transformToByteArray: () => Promise<Uint8Array> }).transformToByteArray();
  const buffer = Buffer.from(bytes);

  try {
    const parsed = await pdfParse(buffer);
    return { text: parsed.text };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`pdf-parse failed: ${message}`);
    return { text: '', warning: `PDF could not be parsed (possibly encrypted): ${message}` };
  }
}
