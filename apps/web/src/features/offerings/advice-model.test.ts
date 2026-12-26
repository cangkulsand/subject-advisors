import { describe, expect, it } from 'vitest';
import { modelCredit, modelName } from '../../components/offerings/advice-model';

describe('AI advice model credit (S4-P004-017)', () => {
  it('names Claude models plainly and keeps other models as given', () => {
    expect(modelName('anthropic/claude-haiku-5.5')).toBe('Claude Haiku 5.5');
    expect(modelName('claude-haiku-5.5')).toBe('Claude Haiku 5.5');
    expect(modelName('openai/gpt-6-luna')).toBe('gpt-6-luna');
  });
  it('credits Cloudflare Workers AI models by a readable name', () => {
    expect(modelCredit('@cf/zai-org/glm-4.7-flash')).toBe('Powered by GLM 4.7 Flash via Cloudflare AI');
    expect(modelCredit('@cf/openai/gpt-oss-120b')).toBe('Powered by gpt-oss-120b via Cloudflare AI');
    expect(modelCredit('anthropic/claude-haiku-5.5')).toBe('Powered by Claude Haiku 5.5 via OpenRouter');
  });
});
