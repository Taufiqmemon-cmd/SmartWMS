import { getWebOrigins } from '../common/env.validation.js';

export function allowedWebOrigins(): string[] {
  return getWebOrigins();
}