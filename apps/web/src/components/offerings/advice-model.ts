const title = (word: string) => word ? word[0]!.toUpperCase() + word.slice(1) : word;
/** "anthropic/claude-haiku-5.5" → "Claude Haiku 5.5"; other models keep their own name. */
export function modelName(model: string): string {
  const [vendor, name = vendor] = model.includes('/') ? model.split('/', 2) as [string, string] : ['', model];
  return vendor === 'anthropic' || name.startsWith('claude-') ? name.split('-').map(title).join(' ') : name;
}
/** "@cf/zai-org/glm-4.7-flash" → "GLM 4.7 Flash": short letter-only parts are acronyms, the rest title case. OpenAI names stay as written (gpt-oss-120b). */
function workersAiName(model: string): string {
  const name = model.split('/').pop() ?? model;
  if (model.startsWith('@cf/openai/')) return name;
  return name.split('-').map(part => /^[a-z]{2,3}$/.test(part) ? part.toUpperCase() : /^[a-z]/.test(part) ? title(part) : part).join(' ');
}
/** Credit line under the advice: Cloudflare Workers AI models start with "@cf/"; the rest come through OpenRouter. */
export function modelCredit(model: string): string {
  return model.startsWith('@cf/') ? `Powered by ${workersAiName(model)} via Cloudflare AI` : `Powered by ${modelName(model)} via OpenRouter`;
}
