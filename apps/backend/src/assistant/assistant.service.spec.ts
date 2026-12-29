import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BadGatewayException,
  GatewayTimeoutException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  AssistantService,
  createAssistantProvider,
  GeminiProvider,
  OllamaProvider,
  OpenAiCompatibleProvider,
} from './assistant.service.js';

describe('AssistantService', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('selects Groq by default for backward compatibility and supports Ollama and Gemini selection', () => {
    expect(createAssistantProvider()).toBeInstanceOf(OpenAiCompatibleProvider);
    vi.stubEnv('SMARTWMS_AI_PROVIDER', 'groq');
    expect(createAssistantProvider()).toBeInstanceOf(OpenAiCompatibleProvider);
    vi.stubEnv('SMARTWMS_AI_PROVIDER', 'ollama');
    expect(createAssistantProvider()).toBeInstanceOf(OllamaProvider);
    vi.stubEnv('SMARTWMS_AI_PROVIDER', 'gemini');
    expect(createAssistantProvider()).toBeInstanceOf(GeminiProvider);
    vi.stubEnv('SMARTWMS_AI_PROVIDER', 'unsupported');
    expect(() => createAssistantProvider()).toThrow(
      'SMARTWMS_AI_PROVIDER must be either "ollama", "groq", or "gemini".',
    );
  });

  it('sends Gemini requests with server-side credentials and converts the response', async () => {
    vi.stubEnv('SMARTWMS_AI_PROVIDER', 'gemini');
    vi.stubEnv('SMARTWMS_AI_API_KEY', 'private-gemini-test-key');
    vi.stubEnv('SMARTWMS_AI_MODEL', 'gemini-flash-latest');
    const fetchMock = vi.fn().mockResolvedValue(new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'Open /locations.' }] } }],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ));
    vi.stubGlobal('fetch', fetchMock);

    await expect(new GeminiProvider().complete([
      { role: 'system', content: 'Assistant instructions' },
      { role: 'user', content: 'Where are locations managed?' },
    ])).resolves.toBe('Open /locations.');

    expect(String(fetchMock.mock.calls[0][0]))
      .toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent');
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect((request.headers as Record<string, string>)['x-goog-api-key'])
      .toBe('private-gemini-test-key');
    const body = JSON.parse(request.body as string);
    expect(body.systemInstruction.parts[0].text).toBe('Assistant instructions');
    expect(body.contents).toEqual([
      { role: 'user', parts: [{ text: 'Where are locations managed?' }] },
    ]);
  });

  it('reports provider configuration without exposing the configured API key', () => {
    vi.stubEnv('SMARTWMS_AI_PROVIDER', 'groq');
    vi.stubEnv('SMARTWMS_AI_API_KEY', 'private-test-key');
    vi.stubEnv('SMARTWMS_AI_MODEL', 'openai/gpt-oss-20b');
    const service = new AssistantService(new OpenAiCompatibleProvider());

    const status = service.getConfigurationStatus();

    expect(status).toEqual({
      provider: 'groq',
      configured: true,
      model: 'openai/gpt-oss-20b',
      apiKeyConfigured: true,
    });
    expect(JSON.stringify(status)).not.toContain('private-test-key');
  });

  it('returns a clear setup error without making a provider request when configuration is absent', async () => {
    vi.stubEnv('SMARTWMS_AI_PROVIDER', 'groq');
    vi.stubEnv('SMARTWMS_AI_API_KEY', '');
    vi.stubEnv('SMARTWMS_AI_MODEL', '');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const service = new AssistantService(new OpenAiCompatibleProvider());

    await expect(service.chat({ question: 'How do I import a warehouse?', history: [] }, 'OPERATOR'))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends only the requested workflow conversation to the configured provider', async () => {
    vi.stubEnv('SMARTWMS_AI_API_KEY', 'synthetic-provider-key');
    vi.stubEnv('SMARTWMS_AI_MODEL', 'synthetic-model');
    const fetchMock = vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ choices: [{ message: { content: 'Open /locations to manage warehouse locations.' } }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ));
    vi.stubGlobal('fetch', fetchMock);
    const service = new AssistantService(new OpenAiCompatibleProvider());

    const result = await service.chat({
      question: 'How can I add a location?',
      history: [{ role: 'user', content: 'I am working in the warehouse module.' }],
    }, 'VIEWER');

    expect(result.answer).toBe('Open /locations to manage warehouse locations.');
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toBeInstanceOf(URL);
    expect(String(fetchMock.mock.calls[0][0]))
      .toBe('https://api.groq.com/openai/v1/chat/completions');
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect((request.headers as Record<string, string>).authorization).toBe('Bearer synthetic-provider-key');
    if (typeof request.body !== 'string') throw new Error('Expected the provider request body to be JSON text');
    const body = JSON.parse(request.body);
    expect(body.model).toBe('synthetic-model');
    expect(body.messages.map((message: { role: string }) => message.role)).toEqual(['system', 'user', 'user']);
    expect(body.messages[0].content).toContain("The signed-in user's role is VIEWER");
    expect(JSON.stringify(body)).not.toContain('customer records');
  });

  it('uses the verified Groq model and endpoint', async () => {
    vi.stubEnv('SMARTWMS_AI_API_KEY', 'synthetic-provider-key');
    vi.stubEnv('SMARTWMS_AI_MODEL', 'openai/gpt-oss-20b');
    const fetchMock = vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ choices: [{ message: { content: 'Open /locations.' } }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ));
    vi.stubGlobal('fetch', fetchMock);
    const service = new AssistantService(new OpenAiCompatibleProvider());

    await service.chat({ question: 'Where are locations managed?', history: [] }, 'VIEWER');

    expect(fetchMock.mock.calls[0][0]).toBeInstanceOf(URL);
    expect(String(fetchMock.mock.calls[0][0]))
      .toBe('https://api.groq.com/openai/v1/chat/completions');
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect((request.headers as Record<string, string>).authorization).toBe('Bearer synthetic-provider-key');
    expect(JSON.parse(request.body as string).model).toBe('openai/gpt-oss-20b');
  });

  it('sends Ollama requests to its local chat API without an API key', async () => {
    vi.stubEnv('SMARTWMS_AI_MODEL', 'llama3.2:3b');
    vi.stubEnv('OLLAMA_BASE_URL', 'http://localhost:11434');
    const fetchMock = vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ message: { content: 'Open /locations.' } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ));
    vi.stubGlobal('fetch', fetchMock);
    const provider = new OllamaProvider();

    await expect(provider.complete([{ role: 'user', content: 'Where are locations managed?' }]))
      .resolves.toBe('Open /locations.');

    expect(String(fetchMock.mock.calls[0][0])).toBe('http://localhost:11434/api/chat');
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect(request.headers).not.toHaveProperty('authorization');
    expect(JSON.parse(request.body as string)).toMatchObject({
      model: 'llama3.2:3b',
      stream: false,
    });
  });

  it('rejects a non-local Ollama URL without making a request', async () => {
    vi.stubEnv('OLLAMA_BASE_URL', 'http://192.168.1.10:11434');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(new OllamaProvider().complete([]))
      .rejects.toThrow('OLLAMA_BASE_URL must use HTTP and point to a local Ollama service.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports an unavailable Ollama service without exposing network details', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('private connection detail')));

    await expect(new OllamaProvider().complete([]))
      .rejects.toThrow('Ollama is unavailable. Start the local Ollama service and try again.');
  });

  it('reports a missing Ollama model with the local pull command', async () => {
    vi.stubEnv('SMARTWMS_AI_MODEL', 'llama3.2:3b');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ error: 'model not found' }),
      { status: 404, headers: { 'content-type': 'application/json' } },
    )));

    await expect(new OllamaProvider().complete([]))
      .rejects.toThrow('Run "ollama pull llama3.2:3b"');
  });

  it('returns a safe configuration error when Groq rejects the configured credential', async () => {
    vi.stubEnv('SMARTWMS_AI_API_KEY', 'synthetic-provider-key');
    vi.stubEnv('SMARTWMS_AI_MODEL', 'openai/gpt-oss-20b');
    const fetchMock = vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ error: { message: 'private provider diagnostic' } }),
      { status: 401, headers: { 'content-type': 'application/json' } },
    ));
    vi.stubGlobal('fetch', fetchMock);
    const service = new AssistantService(new OpenAiCompatibleProvider());

    await expect(service.chat({ question: 'Where are locations managed?', history: [] }, 'VIEWER'))
      .rejects.toThrow('The Groq AI provider rejected its credentials. Check SMARTWMS_AI_API_KEY.');
  });

  it('handles Groq rate limits without exposing provider response details', async () => {
    vi.stubEnv('SMARTWMS_AI_API_KEY', 'synthetic-provider-key');
    vi.stubEnv('SMARTWMS_AI_MODEL', 'openai/gpt-oss-20b');
    const fetchMock = vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ error: { message: 'private provider diagnostic' } }),
      { status: 429, headers: { 'content-type': 'application/json' } },
    ));
    vi.stubGlobal('fetch', fetchMock);

    await expect(new OpenAiCompatibleProvider().complete([]))
      .rejects.toThrow('The Groq AI provider is rate-limited.');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries one transient provider failure and returns the next successful answer', async () => {
    vi.stubEnv('SMARTWMS_AI_API_KEY', 'synthetic-provider-key');
    vi.stubEnv('SMARTWMS_AI_MODEL', 'openai/gpt-oss-20b');
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockResolvedValueOnce(new Response(
        JSON.stringify({ choices: [{ message: { content: 'Open /locations.' } }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ));
    vi.stubGlobal('fetch', fetchMock);

    await expect(new OpenAiCompatibleProvider().complete([])).resolves.toBe('Open /locations.');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('times out provider requests with a safe gateway timeout', async () => {
    vi.useFakeTimers();
    vi.stubEnv('SMARTWMS_AI_API_KEY', 'synthetic-provider-key');
    vi.stubEnv('SMARTWMS_AI_MODEL', 'openai/gpt-oss-20b');
    vi.stubEnv('SMARTWMS_AI_TIMEOUT_MS', '1000');
    vi.stubGlobal('fetch', vi.fn((_endpoint: URL, init: RequestInit) => {
      const response = new Response('{}');
      vi.spyOn(response, 'json').mockImplementation(() => new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      }));
      return Promise.resolve(response);
    }));

    const result = new OpenAiCompatibleProvider().complete([]);
    const assertion = expect(result).rejects.toBeInstanceOf(GatewayTimeoutException);
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
  });

  it('rejects invalid timeout settings before making a provider request', async () => {
    vi.stubEnv('SMARTWMS_AI_API_KEY', 'synthetic-provider-key');
    vi.stubEnv('SMARTWMS_AI_MODEL', 'openai/gpt-oss-20b');
    vi.stubEnv('SMARTWMS_AI_TIMEOUT_MS', 'invalid');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(new OpenAiCompatibleProvider().complete([]))
      .rejects.toThrow('SMARTWMS_AI_TIMEOUT_MS must be between 1000 and 60000.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not expose provider response bodies when a provider call fails', async () => {
    vi.stubEnv('SMARTWMS_AI_API_KEY', 'synthetic-provider-key');
    vi.stubEnv('SMARTWMS_AI_MODEL', 'synthetic-model');
    const fetchMock = vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ error: { message: 'provider-private diagnostic' } }),
      { status: 503, headers: { 'content-type': 'application/json' } },
    ));
    vi.stubGlobal('fetch', fetchMock);
    const service = new AssistantService(new OpenAiCompatibleProvider());

    await expect(service.chat({ question: 'How do I receive an order?', history: [] }, 'OPERATOR'))
      .rejects.toBeInstanceOf(BadGatewayException);
  });
});
