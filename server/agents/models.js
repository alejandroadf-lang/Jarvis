import { hasSecret } from '../env.js';
import { readJson, writeJson } from '../store.js';
import { paidModelsAllowed, paidModelsSource } from './modelPolicy.js';
// Which model each agent actually runs on, and what that model costs.
//
// Every agent used to run on claude-sonnet-5, which was the right default
// and the wrong bill. In a fan-out the leaf specialists dominate the call
// count — the CEO consults four C-suite agents, who consult their own
// reports — and most of those leaves are doing bounded, single-shot work
// (review this copy, poke holes in this idea) rather than orchestration.
// Paying frontier prices for all of it is the company's one genuine
// recurring cost, now that there's no capital model pretending otherwise.
//
// So an agent can name a TIER, and a tier resolves to a concrete model plus
// its price. Two rules keep this from turning into a quality cliff:
//
//   1. Only leaves qualify. A tier is ignored for any agent that
//      orchestrates, acts, or uses an Anthropic server tool — see
//      resolveModelForAgent() below for why that's enforced rather than
//      merely documented.
//   2. It's opt-in. With no OPENROUTER_API_KEY set, every tier collapses
//      back to the default and the company runs exactly as it did before.

export const DEFAULT_TIER = 'frontier';
export const CHEAP_TIER = 'specialist';
// Claude Haiku: the cheap tier on the same Anthropic account as everything else. See
// leavesOnClaude() for when specialists use it instead of OpenRouter.
export const LIGHT_TIER = 'light';
// A third option for leaf agents, for when OpenAI is the provider with credit
// on it. Same leaf-only rule as the others — see canUseAlternativeModel.
export const OPENAI_TIER = 'assistant';
export const GEMINI_TIER = 'analyst';
export const DEEPSEEK_TIER = 'reasoner';
export const GROK_TIER = 'grok';

// Prices are per million tokens and are pinned by hand — same convention as
// the rest of this app. Anthropic's published pricing for claude-sonnet-5
// checked 2026-06-24; OpenRouter's for hermes-4-70b checked 2026-09-10.
// Update here if either moves; nothing else reads a price.
export const MODELS = {
  // Settable from Railway like the alternatives below, for the same reason: the
  // newest model an account can call moves faster than this file is edited (the
  // daily briefing's model check reports it). Moving to a newer model means
  // setting its price beside it, or the spend meter mis-counts the company's
  // biggest cost. Sonnet 5.6 is the default now: it is priced the same as 5.5 and 5
  // ($2 in / $10 out per million tokens), so the move costs nothing on the meter.
  [DEFAULT_TIER]: {
    provider: 'anthropic',
    get model() {
      return (process.env.ANTHROPIC_MODEL || '').trim() || 'claude-sonnet-5-6';
    },
    get inputPricePerMTok() {
      return numberFromEnv('ANTHROPIC_INPUT_PRICE_PER_MTOK', 2.0);
    },
    get outputPricePerMTok() {
      return numberFromEnv('ANTHROPIC_OUTPUT_PRICE_PER_MTOK', 10.0);
    },
  },
  // Haiku 5.5, for the specialists. The cheapest Claude: $0.10 in / $0.50 out per
  // million tokens (for prompts up to 100K tokens), which is below the OpenRouter
  // default this company used for them ($0.13 / $0.40 is the same order, but it needs a
  // second funded account and its own failure modes). Haiku runs on the Anthropic
  // account and credit that already exist, takes the same tool calls as Sonnet, and
  // accepts the adaptive thinking and effort this runner already sends. A different
  // ANTHROPIC_LEAF_MODEL needs its prices set beside it, or the spend meter mis-counts.
  [LIGHT_TIER]: {
    provider: 'anthropic',
    get model() {
      return (process.env.ANTHROPIC_LEAF_MODEL || '').trim() || 'claude-haiku-5-5';
    },
    get inputPricePerMTok() {
      return numberFromEnv('ANTHROPIC_LEAF_INPUT_PRICE_PER_MTOK', 0.1);
    },
    get outputPricePerMTok() {
      return numberFromEnv('ANTHROPIC_LEAF_OUTPUT_PRICE_PER_MTOK', 0.5);
    },
  },
  // Read at call time like the other two alternatives. OpenRouter retires
  // and renames models as readily as anyone, and a pinned name that stops
  // existing should be a variable to change rather than a redeploy — the
  // same reasoning that already applied to OpenAI and Gemini, and no reason
  // for this one to be the exception.
  [CHEAP_TIER]: {
    provider: 'openrouter',
    get model() {
      return (process.env.OPENROUTER_MODEL || '').trim() || 'nousresearch/hermes-4-70b';
    },
    get inputPricePerMTok() {
      return numberFromEnv('OPENROUTER_INPUT_PRICE_PER_MTOK', 0.13);
    },
    get outputPricePerMTok() {
      return numberFromEnv('OPENROUTER_OUTPUT_PRICE_PER_MTOK', 0.4);
    },
  },
  // Model name and prices are read at call time rather than frozen here:
  // OpenAI retires and renames models faster than this file gets edited, and
  // a stale default should be fixable from Railway's variables rather than a
  // redeploy. See agents/openai.js for the env names.
  [OPENAI_TIER]: {
    provider: 'openai',
    get model() {
      return (process.env.OPENAI_MODEL || '').trim() || 'gpt-4o-mini';
    },
    get inputPricePerMTok() {
      return numberFromEnv('OPENAI_INPUT_PRICE_PER_MTOK', 0.15);
    },
    get outputPricePerMTok() {
      return numberFromEnv('OPENAI_OUTPUT_PRICE_PER_MTOK', 0.6);
    },
  },
  // Same again. DeepSeek is the cheapest of the four by a wide margin, which
  // makes the price fields the ones most worth keeping honest: a tier that
  // looks free is a tier the spend cap stops protecting.
  [DEEPSEEK_TIER]: {
    provider: 'deepseek',
    get model() {
      return (process.env.DEEPSEEK_MODEL || '').trim() || 'deepseek-chat';
    },
    get inputPricePerMTok() {
      return numberFromEnv('DEEPSEEK_INPUT_PRICE_PER_MTOK', 0.28);
    },
    get outputPricePerMTok() {
      return numberFromEnv('DEEPSEEK_OUTPUT_PRICE_PER_MTOK', 0.42);
    },
  },
  // xAI's Grok. Here mainly so X search has a key to run on (agents/xai.js),
  // and usable as a tier like the others once XAI_API_KEY is set. Prices are
  // xAI's for the default model when this was written; a different XAI_MODEL
  // needs its own prices set beside it, or the spend cap meters it wrong.
  [GROK_TIER]: {
    provider: 'xai',
    get model() {
      return (process.env.XAI_MODEL || '').trim() || 'grok-4.3';
    },
    get inputPricePerMTok() {
      return numberFromEnv('XAI_INPUT_PRICE_PER_MTOK', 1.25);
    },
    get outputPricePerMTok() {
      return numberFromEnv('XAI_OUTPUT_PRICE_PER_MTOK', 2.5);
    },
  },
  // Read at call time for the same reason as the OpenAI tier above.
  //
  // Priced at 0 by default, for the time being: this company's Gemini key is on
  // the free tier (it answers 429 at the free tier's limits), and a price of 0 is
  // what makes it "free" to the paid-models switch (see modelPolicy.js). That makes
  // the default an assumption about the account, so it fails in one direction: if
  // billing is ever turned on for this key, the spend meter under-counts Gemini
  // and the switch treats it as free. Set both variables to the real prices
  // (previously 0.1 in / 0.4 out) when that happens.
  [GEMINI_TIER]: {
    provider: 'gemini',
    get model() {
      return (process.env.GEMINI_MODEL || '').trim() || 'gemini-2.0-flash';
    },
    get inputPricePerMTok() {
      return numberFromEnv('GEMINI_INPUT_PRICE_PER_MTOK', 0);
    },
    get outputPricePerMTok() {
      return numberFromEnv('GEMINI_OUTPUT_PRICE_PER_MTOK', 0);
    },
  },
};

// Prices feed the daily spend cap, so a wrong one silently mis-meters the
// company's only real cost. Overridable for exactly that reason.
//
// The blank check is not defensive padding. Number('') is 0, and 0 passes a
// ">= 0" test, so an unset variable read as a price of zero — which meant
// every OpenAI and Gemini fallback call was metered at nothing and the daily
// cap quietly stopped counting them. Second time this exact trap has bitten
// in this codebase; the first was a blank profit-share percentage silently
// zeroing every agent's earnings.
function numberFromEnv(name, fallback) {
  const configured = (process.env[name] || '').trim();
  if (!configured) return fallback;
  const raw = Number(configured);
  return Number.isFinite(raw) && raw >= 0 ? raw : fallback;
}

// Which agent runs on which provider, without editing the org chart.
//
// Four tiers existed and two of them — OpenAI and Gemini — were used by no
// agent at all. They were reachable only as fallbacks, which meant the
// company had three providers configured and had never deliberately run a
// single turn on two of them.
//
// Hardcoding the assignment would have been the obvious fix and the wrong
// one. Nobody here has measured which model is better at sizing a market or
// drafting an outreach email; picking by reputation is exactly the kind of
// confident guess this codebase keeps getting caught by. So the assignment
// is configuration, changeable in one Railway variable, and the founder can
// move an agent and watch what happens.
//
// Format: AGENT_MODEL_TIERS="market_researcher:analyst,seo_specialist:assistant"
//
// A malformed entry is dropped rather than thrown, because this is read on
// every agent resolution and a typo should not turn into an outage. An
// unknown *tier* is dropped here; an unknown *agent id* is kept and simply
// never matches anything, which is harmless but silent — so a mistyped agent
// name looks exactly like a working assignment until someone checks which
// model actually ran. Validating ids here would mean importing the rosters,
// and the rosters import this file.
export function agentTierOverrides() {
  const raw = (process.env.AGENT_MODEL_TIERS || '').trim();
  if (!raw) return {};

  const overrides = {};
  for (const entry of raw.split(',')) {
    const [agentId, tier] = entry.split(':').map((part) => (part || '').trim());
    if (agentId && tier && MODELS[tier]) overrides[agentId] = tier;
  }
  return overrides;
}

export function getModelSpec(tier) {
  return MODELS[tier] || MODELS[DEFAULT_TIER];
}

// What still cannot leave the default model, and why the list got much shorter.
//
// This used to refuse any agent with reports, actions *or* server tools,
// because the alternative providers were plain completion calls with no
// tool-use loop — so an orchestrator routed to one would silently lose the
// ability to delegate, which shows up as a vague answer rather than an error.
// That was the right rule for the code as it stood, and its cost was that
// every manager in the chart — the whole C-suite, ten of twenty-two agents —
// ran on the most expensive model available. The company's bill was
// Anthropic-shaped by accident of plumbing, not by choice.
//
// The clients now carry tools (see toolTranslation.js and
// openaiCompatible.js), so reports and actions travel fine. What remains is
// the one thing that genuinely cannot: Anthropic's **server** tools.
// web_search executes inside Anthropic's own infrastructure, so there is
// nothing to translate and no equivalent to send — an agent that searches the
// web has to run on Anthropic.
//
// Still enforced here rather than trusted to each agent definition, for the
// same reason as before: a future edit that gives a tiered agent a server tool
// would otherwise break it silently.
export function canUseAlternativeModel(agent) {
  return (agent.serverTools || []).length === 0;
}

// Whether an agent's turn is a single request in and text out.
//
// Distinct from canUseAlternativeModel, which asks what is *possible*. This asks
// what is bounded. The two were the same question until the clients learned to
// carry tools; conflating them now would move the entire C-suite onto a cheap
// model the moment this deploys, which is not a default anyone chose.
function isLeafAgent(agent) {
  return (agent.reports || []).length === 0 && (agent.actions || []).length === 0;
}

// What an agent runs on when nothing says otherwise.
//
// A leaf defaults cheap: its turn is bounded, and a forgotten `modelTier`
// should cost quality rather than 15x the money (see resolveModelForAgent).
//
// An orchestrator defaults to the frontier model even though it *can* now run
// elsewhere. The capability is new and the judgement is the founder's: moving
// the agent that decides what the company does is a decision to make
// deliberately, with AGENT_MODEL_TIERS, and then to check the results of — not
// something that should happen silently on the next deploy because a gate was
// relaxed. "It became possible" is not "it became the default".
function defaultTierFor(agent) {
  if (!canUseAlternativeModel(agent)) return DEFAULT_TIER;
  return isLeafAgent(agent) ? CHEAP_TIER : DEFAULT_TIER;
}

/**
 * Picks the model spec an agent's turn should actually run on.
 * @param {object} agent - the agent definition
 * @param {boolean} alternativeAvailable - whether the non-default provider is configured
 */
// The founder's switch between models, flipped from WhatsApp with MODE.
//
// AGENT_MODEL_TIERS moves one agent at a time and needs a Railway edit and a
// redeploy, which is the wrong tool for "tokens are expensive this week, run
// cheap" typed on a phone. So there are three positions, persisted in the data
// directory so a redeploy keeps the choice:
//
//   eco    - every agent that can leave Claude runs on the cheapest provider
//            that has a key, managers included. Moving the managers is the
//            decision defaultTierFor() refuses to make silently; MODE ECO is
//            the founder making it out loud.
//   normal - the defaults: leaves cheap, managers on Claude.
//   max    - everything on Claude, for when quality matters more than cost.
//
// A per-agent AGENT_MODEL_TIERS entry still wins in every mode: it is the more
// specific instruction. Agents with web search stay on Claude in every mode,
// because that search runs inside Anthropic and has nowhere else to go.
export const MODEL_MODES = ['eco', 'normal', 'max'];
const MODE_FILE = 'modelMode.json';

export function getModelMode() {
  const saved = readJson(MODE_FILE, {});
  return MODEL_MODES.includes(saved?.mode) ? saved.mode : 'normal';
}

export function setModelMode(mode) {
  const next = String(mode || '').trim().toLowerCase();
  if (!MODEL_MODES.includes(next)) {
    throw new Error(`"${mode}" is not a mode. Use ${MODEL_MODES.map((m) => m.toUpperCase()).join(', ')}.`);
  }
  writeJson(MODE_FILE, { mode: next, setAt: new Date().toISOString() });
  return next;
}

// The alternative tiers, in the order they are tried when two cost the same.
const ALTERNATIVE_TIERS = [DEEPSEEK_TIER, CHEAP_TIER, GEMINI_TIER, OPENAI_TIER, GROK_TIER];

/**
 * The cheapest tier whose provider has a key, by input plus output price, or
 * null when none does. Prices are the same numbers the spend cap meters with,
 * so "cheapest" here is cheapest on the bill.
 */
export function ecoTier() {
  const openRouterAvailable = hasSecret('OPENROUTER_API_KEY');
  const available = ALTERNATIVE_TIERS.filter((tier) => isProviderAvailable(MODELS[tier].provider, openRouterAvailable));
  if (!available.length) return null;
  const cost = (tier) => MODELS[tier].inputPricePerMTok + MODELS[tier].outputPricePerMTok;
  return available.reduce((best, tier) => (cost(tier) < cost(best) ? tier : best));
}

/**
 * Whether the specialists run on Claude Haiku rather than on OpenRouter. On whenever there
 * is an Anthropic key, because that account (and its monthly credit) is the one already
 * paid for; LEAVES_ON_CLAUDE=false returns them to OpenRouter. Haiku is a paid model, so
 * the paid-models switch still applies to it like any other.
 */
export function leavesOnClaude(env = process.env) {
  return hasSecret('ANTHROPIC_API_KEY') && !/^(0|false|no|off)$/i.test((env.LEAVES_ON_CLAUDE || '').trim());
}

/** The spec for "a cheap call": Haiku when specialists run on Claude, else the OpenRouter tier. */
export const leafSpec = () => MODELS[leavesOnClaude() ? LIGHT_TIER : CHEAP_TIER];

// The org chart pins its specialists to CHEAP_TIER (OpenRouter). That pin means "the cheap
// tier", so it is read through here: where Haiku is available the cheap tier is Haiku.
const throughLeafChoice = (tier) => (tier === CHEAP_TIER && leavesOnClaude() ? LIGHT_TIER : tier);

function tierForMode(agent) {
  const mode = getModelMode();
  if (mode === 'max') return DEFAULT_TIER;
  if (mode === 'eco' && canUseAlternativeModel(agent)) return ecoTier() || DEFAULT_TIER;
  const tier = agent.modelTier || defaultTierFor(agent);
  // Only an agent with no server tool moves: web search runs inside Anthropic and is offered
  // per model, so a searching agent keeps the main model it was already on.
  return canUseAlternativeModel(agent) ? throughLeafChoice(tier) : tier;
}

function priced(spec) {
  return `${spec.model} ($${spec.inputPricePerMTok} in / $${spec.outputPricePerMTok} out per million tokens)`;
}

/** The switch's position and what it means, in words for a phone. */
export function describeModelMode() {
  const mode = getModelMode();
  const claude = priced(MODELS[DEFAULT_TIER]);
  // A saved mode outlives deploys, so say when it was chosen: ECO from weeks ago
  // looks like a hardcoded default if nothing shows it was a command.
  const setAt = readJson(MODE_FILE, {})?.setAt;
  const lines = [`Model mode: ${mode.toUpperCase()}${setAt ? `, set by your MODE command on ${String(setAt).slice(0, 10)}` : ' (the default; no MODE command given)'}.`];
  if (mode === 'max') {
    lines.push(`Every agent runs on ${claude}.`);
  } else if (mode === 'eco') {
    const tier = ecoTier();
    lines.push(
      tier
        ? `Every agent, managers included, runs on ${priced(MODELS[tier])}, the cheapest provider with a key. Agents that search the web stay on ${claude}.`
        : 'No cheaper provider has a key, so every agent is still on Claude. Set DEEPSEEK_API_KEY (the cheapest) or OPENROUTER_API_KEY in Railway to make ECO save money.'
    );
  } else {
    const leaves = leavesOnClaude() ? priced(MODELS[LIGHT_TIER]) : hasSecret('OPENROUTER_API_KEY') ? priced(MODELS[CHEAP_TIER]) : `${claude}, because OPENROUTER_API_KEY is not set`;
    lines.push(`Specialists run on ${leaves}. Managers and agents that search the web run on ${claude}.`);
  }
  if (Object.keys(agentTierOverrides()).length) {
    lines.push('AGENT_MODEL_TIERS in Railway still decides for the agents it names.');
  }
  lines.push('Switch with MODE ECO, MODE NORMAL or MODE MAX.');
  return lines.join('\n');
}

function resolveBeforePolicy(agent, alternativeAvailable) {
  // The founder's assignment wins over the org chart's. Still subject to
  // every rule below, so moving an orchestrator onto a cheap tier is
  // ignored rather than quietly stripping its ability to delegate.
  //
  // A leaf with no tier at all falls to the cheap one rather than the default.
  // It used to fall to the default, which meant forgetting `modelTier` on a new
  // leaf agent put it on the frontier model silently and permanently — and two
  // of them had been running there for weeks at roughly 15x the necessary cost,
  // looking exactly like every correctly-tagged agent from the outside. Nothing
  // reported it because nothing was wrong: a missing field read as a
  // deliberate default.
  //
  // Defaulting the other way means a forgotten field costs quality instead of
  // money, which is the better failure here: canUseAlternativeModel has already
  // established this agent needs no tools, every leaf on the roster was
  // deliberately cheap anyway, and AGENT_MODEL_TIERS can move any single agent
  // back without a deploy.
  const tier = agentTierOverrides()[agent.id] || tierForMode(agent);
  const spec = getModelSpec(tier);
  if (spec.provider === 'anthropic') return spec;
  if (!isProviderAvailable(spec.provider, alternativeAvailable) || !canUseAlternativeModel(agent)) {
    return MODELS[DEFAULT_TIER];
  }
  return spec;
}

/**
 * The model an agent runs on, with the founder's paid-models switch applied last.
 * Everything above this decides what the agent *would* run on; this decides
 * whether the company may pay for it.
 */
export function resolveModelForAgent(agent, alternativeAvailable) {
  return applyModelPolicy(resolveBeforePolicy(agent, alternativeAvailable));
}

// --- free by default -------------------------------------------------------------
//
// "Free" is a price, not a list of providers: a model is free when its input and
// output prices are both 0. A free-tier Gemini key or an OpenRouter ":free" model
// is declared free by setting its price variables to 0, which is also what makes
// the spend meter read $0 for it. See modelPolicy.js for the switch itself.

/** True when running this model costs nothing. */
export function isFreeSpec(spec) {
  return spec?.inputPricePerMTok === 0 && spec?.outputPricePerMTok === 0;
}

/** May this model be used right now: the switch is on, or the model is free. */
export function specAllowed(spec) {
  return paidModelsAllowed() || isFreeSpec(spec);
}

// The order a free model is looked for in. Gemini first only because its free
// tier is the one with a key most likely to exist; any tier priced at 0 counts.
const FREE_ORDER = [GEMINI_TIER, CHEAP_TIER, OPENAI_TIER, DEEPSEEK_TIER, GROK_TIER, DEFAULT_TIER];

/** The first free model that has a key, or null. */
export function freeSpec() {
  for (const tier of FREE_ORDER) {
    const spec = MODELS[tier];
    if (spec && isFreeSpec(spec) && isProviderAvailable(spec.provider, hasSecret('OPENROUTER_API_KEY'))) return spec;
  }
  return null;
}

/**
 * A paid model while paid models are off becomes the first free one. When there
 * is none the paid spec is returned unchanged and createMessage refuses it with
 * a message that names the fix, rather than this quietly picking a paid model.
 */
export function applyModelPolicy(spec) {
  if (specAllowed(spec)) return spec;
  return freeSpec() || spec;
}

/** Whether Claude's web search can be used: it needs Claude, and Claude must be allowed. */
export function webSearchAvailable() {
  return specAllowed(MODELS[DEFAULT_TIER]) && hasSecret('ANTHROPIC_API_KEY');
}

/** The refusal for a paid model with no free alternative. Not an outage: it must not trigger failover. */
export function paidModelsOffError(spec) {
  const err = new Error(
    `Paid models are switched off and no free model is available, so ${spec?.model || 'this model'} was not used. ` +
      'A model is free when its input and output price variables are both 0. Gemini is priced at 0 by default, so set GEMINI_API_KEY (a free-tier key), ' +
      'or point OPENROUTER_MODEL at a ":free" model with both OPENROUTER price variables 0. To allow paid models, send PAID MODELS ON.'
  );
  // 400, and worded to avoid the outage patterns in agentRunner's isProviderOutage.
  err.status = 400;
  err.code = 'PAID_MODELS_OFF';
  return err;
}

/** The switch and what it leaves usable, for SPEND and PAID MODELS. */
export function describeModelPolicy() {
  const on = paidModelsAllowed();
  const free = FREE_ORDER.map((t) => MODELS[t]).filter((spec, i, all) => spec && isFreeSpec(spec) && isProviderAvailable(spec.provider, hasSecret('OPENROUTER_API_KEY')) && all.indexOf(spec) === i);
  const freeList = free.length ? free.map((spec) => spec.model).join(', ') : 'none configured';
  return on
    ? `Paid models: ON (from ${paidModelsSource()}). Every configured model may be used. Free models available: ${freeList}. PAID MODELS OFF returns to free only.`
    : `Paid models: OFF (from ${paidModelsSource()}). Only models priced at 0 are used. Free models available: ${freeList}. PAID MODELS ON allows the rest.`;
}

// `alternativeAvailable` predates there being more than one alternative, and
// still means OpenRouter — callers pass isOpenRouterConfigured(). OpenAI is
// checked directly rather than threaded through every call site.
function isProviderAvailable(provider, openRouterAvailable) {
  if (provider === 'openai') return hasSecret('OPENAI_API_KEY');
  if (provider === 'gemini') return hasSecret('GEMINI_API_KEY');
  if (provider === 'deepseek') return hasSecret('DEEPSEEK_API_KEY');
  if (provider === 'xai') return hasSecret('XAI_API_KEY');
  return openRouterAvailable;
}
