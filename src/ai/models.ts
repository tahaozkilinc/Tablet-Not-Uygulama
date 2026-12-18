/** Model kimliklerini ekranda gosterilecek okunur adlara cevirir. */
export type ModelProvider = 'gemini' | 'claude' | 'openai' | 'server';

const cap = (w: string) => (/^\d/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1));

export function modelLabel(provider: ModelProvider, id: string): string {
  if (!id) return provider === 'gemini' ? 'Gemini' : provider === 'claude' ? 'Claude' : provider === 'openai' ? 'ChatGPT' : 'Hatt';
  if (provider === 'gemini' || id.startsWith('gemini')) {
    const words = id.replace(/^gemini-?/, '').replace(/-latest$/, '').split('-').filter(Boolean);
    return ['Gemini', ...words.map(cap)].join(' ');
  }
  if (provider === 'claude' || id.startsWith('claude')) {
    // claude-opus-5-5 -> Claude Opus 5.5 ; claude-haiku-5-5 -> Claude Haiku 5.5
    const m = /^claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(id);
    if (m) return `Claude ${cap(m[1])} ${m[2]}${m[3] ? `.${m[3]}` : ''}`;
    return id;
  }
  if (provider === 'openai' || /^gpt|^o\d/.test(id)) return id.replace(/^gpt/i, 'GPT');
  return id;
}

/** Ucretsiz surumde ucretsiz olan saglayici. */
export function isFreeProvider(provider: ModelProvider): boolean {
  return provider === 'gemini';
}
