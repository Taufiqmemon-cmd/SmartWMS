import { describe, expect, it, vi } from 'vitest';
import { AssistantController } from './assistant.controller.js';

describe('AssistantController', () => {
  it('returns configuration status without provider secrets', () => {
    const status = {
      provider: 'groq',
      configured: true,
      model: 'openai/gpt-oss-20b',
      apiKeyConfigured: true,
    };
    const assistant = { getConfigurationStatus: vi.fn().mockReturnValue(status) };
    const controller = new AssistantController(assistant as never);

    const result = controller.status();

    expect(result).toEqual(status);
    expect(JSON.stringify(result)).not.toContain('private-test-key');
    expect(assistant.getConfigurationStatus).toHaveBeenCalledOnce();
  });
});
