import {
  BadRequestException,
  Injectable,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { getMaxUploadSize } from '../common/env.validation.js';

const MULTIPART_FIELD_SIZE_BYTES = 16 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function formatUploadSize(size: number): string {
  const mib = size / (1024 * 1024);
  return Number.isInteger(mib) ? `${mib} MiB` : `${size} bytes`;
}

export function normalizeCsvUploadError(error: unknown): Error | undefined {
  const cause = isRecord(error) ? error.cause : undefined;
  const multerError = isRecord(cause) ? cause : error;
  if (!isRecord(multerError) || typeof multerError.code !== 'string' || !multerError.code.startsWith('LIMIT_')) {
    return undefined;
  }

  if (multerError.code === 'LIMIT_FILE_SIZE') {
    return new PayloadTooLargeException(
      `CSV file exceeds the configured upload limit of ${formatUploadSize(getMaxUploadSize())}.`,
    );
  }

  return new BadRequestException('CSV upload exceeds the allowed multipart field or file count limits.');
}

@Injectable()
export class CsvUploadInterceptor implements NestInterceptor {
  private readonly fileInterceptor = new (FileInterceptor('file', {
    limits: {
      fileSize: getMaxUploadSize(),
      fieldSize: MULTIPART_FIELD_SIZE_BYTES,
      fields: 4,
      files: 1,
      parts: 5,
    },
  }))();

  async intercept(context: ExecutionContext, next: CallHandler) {
    try {
      return await this.fileInterceptor.intercept(context, next);
    } catch (error) {
      const normalizedError = normalizeCsvUploadError(error);
      if (normalizedError) throw normalizedError;
      throw error;
    }
  }
}
