// The models the consultant can put on a question, and the meter on each.
//
// One question, several model families, each answering alone: that is the
// point of the panel. A single model reviewing this company's plan will be
// wrong in its own consistent way; two or three that disagree show where the
// judgement is soft. So this offers every model that is configured (Claude
// always, then OpenAI, Gemini, Grok, DeepSeek and the OpenRouter tier when their
// keys are set) behind one call, priced with the same tables the rest of the
// company is metered by, and counted against the daily cap and the digest's own
// budget. Nothing here has tools: a consultant reads and writes, it acts on
// nothing.

import { MODELS, DEFAULT_TIER, CHEAP_TIER, OPENAI_TIER, GEMINI_TIER, DEEPSEEK_TIER, GROK_TIER, specAllowed } from '../agents/models.js';
import { isOpenAIConfigured, createCompletion as openai } from '../agents/openai.js';
import { isGeminiConfigured, createCompletion as gemini } from '../agents/gemini.js';
import { isGrokConfigured, createCompletion as grok } from '../agents/xai.js';
import { isDeepSeekConfigured, createCompletion as deepseek } from '../agents/deepseek.js';
import { isOpenRouterConfigured, createCompletion as openrouter } from '../agents/openrouter.js';
import { priceUsage } from '../usage.js';
import { recordSpend, assertUnderDailyCap, withSpendContext } from '../spend.js';

/** A ceiling for one digest, shared by every call it makes. */
export function createBudget(limitUsd) {
  let spent = 0;
  return {
    limit: limitUsd,
    add(usd) {
      spent += Number(usd) || 0;
    },
    get spent() {
      return spent;
    },
    remaining: () => Math.max(0, limitUsd - spent),
    assertRoom() {
      if (spent >= limitUsd) throw new Error(`the consultant's budget for one digest ($${limitUsd}) is spent`);
    },
  };
}

const tokens = (u = {}) => ({
  inputTokens: u.input_tokens || 0,
  outputTokens: u.output_tokens || 0,
  cacheWriteTokens: u.cache_creation_input_tokens || 0,
  cacheReadTokens: u.cache_read_input_tokens || 0,
});

const textOf = (res) => (res?.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();

/**
 * The models to ask, most trusted first. Claude leads when it is allowed (paid
 * models on) and has a key; the others are there when their keys are and, with
 * paid models off, only if they are priced at 0.
 */
export function panelMembers({ anthropic } = {}) {
  const members = [
    // retryEmpty: a Claude model can spend the whole token allowance thinking and
    // return no text at all (stop_reason max_tokens); ask() then tries once more
    // with more room. It does not turn thinking off to make room: newer Claude
    // models refuse `thinking: {type: "disabled"}` with a 400, which is what the
    // first version of this retry sent, and the briefing lost Claude's answer to it
    // every morning. A larger ceiling costs nothing unless it is used. Effort is
    // stated because its default moved between models (high on 5.5, medium on 5.6).
    { name: 'Claude', tier: DEFAULT_TIER, retryEmpty: true, create: (p) => anthropic.messages.create({ model: p.model, system: p.system, messages: p.messages, max_tokens: p.maxTokens, output_config: { effort: 'medium' } }) },
  ];
  const add = (name, tier, configured, create) => configured() && members.push({ name, tier, create: (p) => create({ model: p.model, system: p.system, messages: p.messages, maxTokens: p.maxTokens }) });
  add('OpenAI', OPENAI_TIER, isOpenAIConfigured, openai);
  add('Gemini', GEMINI_TIER, isGeminiConfigured, gemini);
  add('Grok', GROK_TIER, isGrokConfigured, grok);
  add('DeepSeek', DEEPSEEK_TIER, isDeepSeekConfigured, deepseek);
  add('Hermes (OpenRouter)', CHEAP_TIER, isOpenRouterConfigured, openrouter);
  // While paid models are off, only those priced at 0 sit on the panel. The list
  // can then be empty (no free model is configured); the briefing still goes out
  // with its computed sections and says so, instead of failing to send at all.
  return members.filter((m) => specAllowed(MODELS[m.tier]));
}

/**
 * One completion from one member: checked against the daily cap first,
 * metered into it after, and added to the digest's budget. Resolves to
 * { text, usd, model, stopReason }. An empty text is returned, not thrown, so
 * the caller can still count what the call cost.
 */
export async function ask(member, { system, user, maxTokens = 1800 }, budget) {
  budget?.assertRoom();
  assertUnderDailyCap();
  const spec = MODELS[member.tier];
  const model = spec.model;
  const call = async (extra = {}) => {
    const res = await withSpendContext({ source: 'consultant', agentId: member.name }, () =>
      member.create({ model, system, messages: [{ role: 'user', content: user }], ...extra }),
    );
    const t = tokens(res?.usage);
    const usd = priceUsage(t, spec);
    recordSpend(usd, { cacheWriteTokens: t.cacheWriteTokens, cacheReadTokens: t.cacheReadTokens });
    budget?.add(usd);
    return { text: textOf(res), usd, stopReason: res?.stop_reason || null };
  };
  // Thinking shares the ceiling with the answer, so a Claude member starts with
  // room for both; the retry triples what was asked, within what a non-streaming
  // request allows.
  const first = member.retryEmpty ? Math.max(maxTokens, 8000) : maxTokens;
  let out = await call({ maxTokens: first });
  if (!out.text && out.stopReason === 'max_tokens' && member.retryEmpty) {
    try {
      budget?.assertRoom();
      assertUnderDailyCap();
      const again = await call({ maxTokens: Math.min(first * 2, 16_000) });
      out = { ...again, usd: out.usd + again.usd };
    } catch (err) {
      // The first call was paid for and is already in the budget; report it, and why the retry did not happen.
      out = { ...out, retryError: String(err?.message || err).slice(0, 200) };
    }
  }
  return { ...out, model };
}
