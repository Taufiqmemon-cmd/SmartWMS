import { Module } from '@nestjs/common';
import { ImportsController } from './imports.controller.js';
import { ImportsService } from './imports.service.js';
import { CsvUploadInterceptor } from './csv-upload.interceptor.js';

@Module({
  controllers: [ImportsController],
  providers: [ImportsService, CsvUploadInterceptor],
})
export class ImportsModule {}