import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AssistantChatDto } from './assistant.dto.js';
import { AssistantService } from './assistant.service.js';
import { ReadOnlyPost } from '../auth/roles.decorator.js';

const assistantThrottle = { default: { ttl: 60_000, limit: 10 } };

@Controller('assistant')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Get('status')
  status() {
    return this.assistant.getConfigurationStatus();
  }

  @Post('chat')
  @ReadOnlyPost()
  @Throttle(assistantThrottle)
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
  chat(@Body() request: AssistantChatDto, @Req() context: { user: { role: string } }) {
    return this.assistant.chat(request, context.user.role);
  }
}
