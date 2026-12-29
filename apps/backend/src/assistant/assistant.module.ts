import { Module } from '@nestjs/common';
import { AssistantController } from './assistant.controller.js';
import { AssistantService, createAssistantProvider, SMARTWMS_AI_PROVIDER } from './assistant.service.js';

@Module({
  controllers: [AssistantController],
  providers: [
    AssistantService,
    { provide: SMARTWMS_AI_PROVIDER, useFactory: createAssistantProvider },
  ],
})
export class AssistantModule {}
