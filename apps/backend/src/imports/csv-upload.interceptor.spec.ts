import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { Readable } from 'node:stream';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CsvUploadInterceptor, normalizeCsvUploadError } from './csv-upload.interceptor.js';

describe('CSV upload multipart errors', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('returns a clear 413 response for a file above the configured limit', () => {
    vi.stubEnv('MAX_UPLOAD_SIZE', '');
    const cause = Object.assign(new Error('File too large'), { code: 'LIMIT_FILE_SIZE' });
    const error = new PayloadTooLargeException('File too large', { cause });

    const normalized = normalizeCsvUploadError(error);

    expect(normalized).toBeInstanceOf(PayloadTooLargeException);
    expect((normalized as PayloadTooLargeException).getStatus()).toBe(413);
    expect((normalized as PayloadTooLargeException).getResponse()).toMatchObject({
      message: 'CSV file exceeds the configured upload limit of 4 MiB.',
    });
  });

  it('returns a clear 400 response for other multipart limit errors', () => {
    const error = Object.assign(new Error('Too many fields'), { code: 'LIMIT_FIELD_COUNT' });

    const normalized = normalizeCsvUploadError(error);

    expect(normalized).toBeInstanceOf(BadRequestException);
    expect((normalized as BadRequestException).getStatus()).toBe(400);
  });

  it('does not convert unrelated errors', () => {
    expect(normalizeCsvUploadError(new Error('Unexpected storage failure'))).toBeUndefined();
  });

  it('rejects a multipart file one byte over the 4 MiB cap with a clear 413', async () => {
    vi.stubEnv('MAX_UPLOAD_SIZE', '');
    const boundary = 'smartwms-test-boundary';
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="data.csv"\r\nContent-Type: text/csv\r\n\r\n`),
      Buffer.alloc(4 * 1024 * 1024 + 1, 'a'),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const request = Object.assign(Readable.from([body]), {
      headers: {
        'content-type': `multipart/form-data; boundary=${boundary}`,
        'content-length': String(body.length),
      },
      method: 'POST',
      complete: true,
    });
    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => ({}),
      }),
    } as ExecutionContext;
    const next = { handle: () => of(undefined) } as CallHandler;

    await expect(new CsvUploadInterceptor().intercept(context, next)).rejects.toMatchObject({
      status: 413,
      response: { message: 'CSV file exceeds the configured upload limit of 4 MiB.' },
    });
  });
});
