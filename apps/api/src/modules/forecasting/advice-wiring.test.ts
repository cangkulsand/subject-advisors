import { expect, it, vi } from 'vitest';
import type { AuthDependencies } from '../auth/contracts';
import { createForecastingHandler } from './index';
import { handleForecastingRequest } from './routes';

vi.mock('./routes', () => ({ handleForecastingRequest: vi.fn() }));

it('keeps the coordinator on the rules-only path even when the Worker has AI credentials', () => {
  const env = {
    DATABASE_URL: 'postgres://test:test@localhost/test',
    CLERK_SECRET_KEY: 'test',
    OPENROUTER_API_KEY: 'test',
    AI_ADVICE_MODELS: 'test/model',
  };
  const handler = createForecastingHandler(env, {} as AuthDependencies);
  handler(new Request('https://test.invalid/api/coordinator/forecast-live/advice', { method: 'POST' }));
  expect(vi.mocked(handleForecastingRequest).mock.calls[0]![1].adviceWriter).toBeUndefined();
});
