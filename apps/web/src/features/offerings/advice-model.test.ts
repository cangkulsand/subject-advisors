import { describe, expect, it } from 'vitest';
import { modelName } from './OfferingsAdvicePanel';

describe('AI advice model credit (S4-P004-017)', () => {
  it('names Claude models plainly and keeps other models as given', () => {
    expect(modelName('anthropic/claude-haiku-5.5')).toBe('Claude Haiku 5.5');
    expect(modelName('claude-haiku-5.5')).toBe('Claude Haiku 5.5');
    expect(modelName('openai/gpt-6-luna')).toBe('gpt-6-luna');
  });
});
