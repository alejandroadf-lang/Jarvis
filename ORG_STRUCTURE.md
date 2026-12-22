# The Company: a virtual IT-company executive team

"Executive Team" mode turns Jarvis from a single assistant into a small
company of Claude agents, organized as a real IT-company org chart. Ask it
anything — from "draft a Q4 marketing plan" to "what should our pricing
model be" — and the CEO agent figures out who on the team should actually
answer it, consults them, and gives you back one synthesized answer.

There's also a **Venture Studio** mode upstream of the company — a small
brainstorming team that turns a raw idea into a funded venture and hands it
to the CEO to execute, against a real (small!) cash balance. See
[Venture Studio: where ideas come from](#venture-studio-where-ideas-come-from)
below.

## Architecture: orchestrator-workers

This is Anthropic's **orchestrator-workers** workflow pattern (see
["Building Effective Agents"](https://www.anthropic.com/research/building-effective-agents))
applied to an org chart instead of a single task. The same shape shows up
in Anthropic's ["multi-agent research system"](https://www.anthropic.com/engineering/multi-agent-research-system)
post and in the Claude Agent SDK's subagent model: a **lead agent** breaks a
request down and delegates pieces of it to **specialized subagents**, then
synthesizes what comes back.

Here, every manager in the org chart is *itself* an orchestrator for its
own direct reports, so delegation recurses down the chart:

```
CEO
├── CTO (technology & product)
│   ├── Engineering Lead
│   ├── Product Manager
│   ├── Solutions Architect
│   ├── Security Reviewer
│   └── QA & Test Engineer
├── CFO (finance)
│   └── Finance & Accounting Manager
├── CMO (marketing)
│   ├── Marketing Manager
│   ├── SEO Specialist
│   └── Brand Strategist
├── COO (operations)
│   ├── Sales & Commercial Manager
│   ├── Customer Support Manager
│   ├── Implementation Manager
│   └── HR & People Manager
└── Devil's Advocate (argues against the plan)
```

Each agent that has direct reports gets them exposed as **tools** (e.g. the
CEO can call `consult_cto`, `consult_cfo`, `consult_cmo`, `consult_coo`).
When an agent calls one of those tools, the server runs that report as its
own agent (which may itself delegate further down), feeds the answer back
as a `tool_result`, and lets the manager keep going until it has a final
answer. A manager is free to just answer directly for anything in its own
remit — delegation only happens when a request genuinely needs a report's
domain expertise. See `server/agents/agentRunner.js` for the loop and
`server/agents/orgChart.js` for every role's system prompt.

`agentRunner.js` doesn't know or care which org chart it's driving — it
takes an `agents` map (see `server/agents/registry.js`) as a parameter, so
the exact same engine also runs the Venture Studio team below. An agent can
also define `actions`: extra tools that aren't delegation but a real side
effect (the Studio's `propose_venture` is one), handled by an
`actionHandlers` map the caller supplies.

The UI shows which agents actually contributed to a reply as small badges
under the message, so you can see the delegation path (e.g. `CEO → CTO →
Product Manager`).

## The roster

| Role | Reports to | Owns |
|---|---|---|
| CEO | — | Vision, strategy, cross-functional decisions |
| CTO | CEO | Technical strategy, architecture, engineering delivery, product roadmap |
| CFO | CEO | Financial strategy, pricing, fundraising, fiscal discipline |
| CMO | CEO | Brand, positioning, go-to-market strategy |
| COO | CEO | Day-to-day ops: sales execution, support, delivery, people |
| Devil's Advocate | CEO | Arguing the other side of any plan, claim, or decision |
| Engineering Lead | CTO | Software design and delivery |
| Product Manager | CTO | Requirements, prioritization, roadmap |
| Solutions Architect | CTO | Pre-sales technical scoping, solution design |
| Finance & Accounting Manager | CFO | Bookkeeping, invoicing, tax/compliance, reporting |
| Marketing Manager | CMO | Campaigns, content, channels |
| Sales & Commercial Manager | COO | Pipeline, proposals, negotiation, contracts |
| Customer Support Manager | COO | Post-sale support, ticket triage, customer health |
| Implementation Manager | COO | Onboarding and delivery of signed projects |
| HR & People Manager | COO | Hiring, onboarding, culture, policy |
| SEO Specialist | CMO | Technical SEO, on-page optimization, keyword/content strategy |
| Brand Strategist | CMO | Voice consistency, competitive positioning research |
| Security Reviewer | CTO | Vulnerability review (OWASP Top 10, secrets, unsafe patterns) |
| QA & Test Engineer | CTO | Code review rigor, test coverage, correctness |
| Atlassian Forge Engineer | CTO | Happy Company's code: Forge manifest, UI Kit, storage, scopes, Marketplace rules |
| Privacy & Works-Council Officer | CTO | Reviews every Happy Company change and claim against its privacy promises, GDPR and works-council law |
| Occupational Health Researcher | CTO | Burnout and psychosocial-risk evidence, ISO and national frameworks, Happy Company's thresholds and validation |
| Pilot & Partnerships Manager | COO | Happy Company pilots, partner outreach (drafts only), the Marketplace listing |

This is deliberately close to how a real early-stage IT company is
structured — a lean C-suite, with one specialist owning each of the
functions a company actually needs to sell, build, deliver, and support a
product: marketing, engineering/product, commercial (solutions +
sales), customer support, implementation, and finance/accounting, plus
people operations to keep the team itself running.

### The one role a real company doesn't have

The Devil's Advocate is the exception, and it is there because of the shape
of the CEO's turn rather than anything a real company does. The CEO
synthesises four reports from four leads who each have a reason to want
their own department to look good. Nothing in that arrangement produces
"this won't work," so it was added as an agent instead of as a sentence in
the CEO's prompt — for the same reason the Venture Studio has a Validation
Critic. A paragraph asking you to be skeptical about your own plan loses to
the plan, every time; a separate turn whose entire job is the other side
does not.

It is deliberately a leaf with no actions: it argues and cannot act, which
is also what lets it run on a cheap tier (see `canUseAlternativeModel` in
`server/agents/models.js`). Its prompt is written against the failure mode
that kills critics — objecting to everything until nobody reads you — so it
is required to name the cheapest way to find out rather than only the risk,
and to say "nothing to add" when that is the honest answer.

### Credit: roles adapted from ECC

The SEO Specialist, Brand Strategist, Security Reviewer, and QA & Test
Engineer are adapted from [Affaan Mustafa](https://github.com/affaan-m)'s
["Everything Claude Code" (ECC)](https://github.com/affaan-m/ecc) — the
MIT-licensed library of Claude Code subagents and skills he open-sourced
after winning the Anthropic x Forum Ventures hackathon. Their
responsibilities, review priorities (e.g. the SEO Specialist's
critical/high/medium audit tiers, the Security Reviewer's OWASP-Top-10
pattern table, the QA Engineer's confidence-gated review checklist), and
quality bars are drawn from ECC's `seo-specialist`, `brand-voice`,
`security-reviewer`, and `code-reviewer` agents/skills — rewritten as
personas for this org chart's `agentRunner.js` rather than copied
verbatim. See `server/agents/orgChart.js` for the adapted prompts.

## How it works, end to end

1. `POST /api/company/chat` receives `{ sessionId, message }`.
2. The server loads that session's CEO-level conversation history (kept
   separate from Jarvis's personal-assistant history) and runs
   `runAgent({ agentId: 'ceo', ... })`.
3. `runAgent` calls the Claude API with the CEO's system prompt and a tool
   per direct report. If the CEO calls a tool, the server recursively runs
   that report as its own agent (with a fresh, single-turn brief — reports
   don't see the whole conversation, only the task they're given), and
   feeds the result back as a `tool_result`. This repeats until the agent
   produces a final text answer.
4. Only the **final** user message and assistant answer are persisted to
   session history — the intermediate delegation steps aren't replayed on
   the next turn, to keep the context small and the pattern composable.
5. `GET /api/company/org-chart` returns the sanitized org chart (no system
   prompts) so the UI can render the tree in the sidebar.

## Extending the team

To add a new department or role, add one entry to `AGENTS` in
`server/agents/orgChart.js`:

```js
legal_manager: {
  id: 'legal_manager',
  title: 'Legal & Compliance Manager',
  department: 'Operations',
  reportsTo: 'coo',
  reports: [],
  mission: 'Owns contracts review, compliance, and legal risk.',
  toolDescription: 'Consult for contract review, compliance questions, or legal risk.',
  systemPrompt: `You are the Legal & Compliance Manager. ...`,
},
```

Then add `'legal_manager'` to that manager's `reports` array (e.g. the
COO's). Nothing else needs to change — the orchestrator builds its tool
list from the org chart at request time, so the new role is reachable
immediately.

## Trying it

```bash
npm run install:all
npm run dev:server   # localhost:3001, needs ANTHROPIC_API_KEY in server/.env
npm run dev:client   # localhost:5173
```

Switch to the **Executive Team** tab in the header, and ask it something
that spans departments — e.g. "we want to launch a new product line, what
do we need to get there?" — to see it delegate across the org chart.

## Venture Studio: where ideas come from

The Executive Team is good at *executing* — it assumes you already know
what to build. The Studio is upstream of that: a small brainstorming team
that helps find the next idea, pressure-tests it, and turns it into a real
venture the Executive Team can pick up.

```
Venture Partner
├── Market Researcher       — market sizing, megatrends, competitors
├── Ideation Facilitator    — wide, divergent, ambitious raw idea generation
├── Business Case Analyst   — costs, pricing, path to $1M+ revenue, milestones
├── Scale Strategist        — TAM/ceiling sizing, expansion mechanism
└── Validation Critic       — deliberate skeptic (including "is this big enough")
```

It's the same orchestrator-workers engine as the Executive Team (see
`server/agents/ideationTeam.js`), just applied to brainstorming instead of
execution: the Venture Partner runs the session, pulls in whichever
specialist a step of the conversation actually needs, and converges on one
strong idea rather than assuming the first idea is the right one.

### Calibrated for ambition, not just cash-on-hand

Early versions of this team converged on trivially small ideas (a resume
app, a to-do list) because every prompt kept reminding agents how little
money was in the treasury — a classic failure mode where "budget is small"
quietly becomes "so pick something small." The treasury is gone now (see
[The economic model](#the-economic-model-no-capital-required) below), which
removes the cause rather than the symptom: there is no cash-on-hand figure
left to anchor on. The ambition bar is explicit on top of that
— a believable path to **$1M+ in annual revenue within a few years**, in a
market big enough to support that. The Ideation Facilitator has a standing
list of oversaturated, low-ambition categories (generic resume/CV builders,
to-do apps, habit trackers, note-taking apps) to skip by default unless
there's a real differentiated wedge, and the Validation Critic is
instructed to flag "too small to matter" with the same force it flags
infeasibility. `propose_venture` enforces this structurally too: `marketSize`
and `pathToMillions` are *required* fields, so the Venture Partner literally
cannot log a proposal without naming the market and the mechanism to real
scale.

### Grounded in real research, not just recall

The Market Researcher and Scale Strategist both have Anthropic's hosted
`web_search_20250305` tool enabled (`serverTools` on the agent definition
in `ideationTeam.js`, passed straight through to the API by
`agentRunner.js` — Anthropic executes the search server-side and folds the
results into the same response, so no extra round trip is needed in our
dispatch loop). This is what lets those two agents cite a real TAM figure,
recent funding activity, or actual competitor pricing instead of reciting
a number from training data that might be stale or simply invented-sounding.
Each is capped at `max_uses: 4` per invocation to bound cost and latency;
both are instructed to say when a claim came from a search versus their
own estimate. Web search is billed per search by Anthropic, separately
from token usage — a Studio conversation that leans on these two agents
will cost a bit more than one that doesn't.

### The economic model: no capital required

This company runs on **no seed capital at all**, and that's the deliberate
design, not a missing feature.

The reasoning is simple. The dominant cost in a normal business is people —
salaries are what makes a runway finite and what forces a business to raise
money before it can start. This company's people are agents. Their marginal
cost is model spend: cents per meeting, not thousands per month. Remove
the biggest line item from the cost side and the case for holding capital
before starting mostly evaporates with it.

An earlier version of this project modelled a **$100 seed** released to
ventures in staged tranches, and it actively made the company worse. Every
prompt carried a shrinking balance, and agents dutifully reasoned about
affordability on a business whose real costs were a rounding error. It
priced a constraint that doesn't exist and, worse, it put a human approval
gate in front of *starting* something that costs nothing to start.

What replaced it:

- **No seed, no balance, no budget ceiling.** Nothing is blocked for lack
  of money. `server/finance/ledger.js` no longer has a `capital` or
  `investment` transaction type, no starting balance, and no `getBalance()`.
- **A venture is `active` the moment the studio starts it.** There is no
  `proposed` waiting room and no greenlight step, because there was no
  money to release. `propose_venture` starts it outright.
- **Milestones survive; tranches don't.** How a venture proves itself is by
  hitting milestones, not by unlocking money. `report_milestone_progress`
  stays, `request_tranche` is gone entirely.

#### What the books still track

The ledger is now only the money that's genuinely real, as an append-only
transaction log (`server/data/ledger.json`, not committed — see
`.gitignore`), so every figure is a fold over auditable history:

- `revenue` — money a venture actually brought in
- `expense` — money actually paid out (a domain, an ad test, a subscription)

`GET /api/ventures/ledger` returns `{ revenue, expenses, net, transactions }`.
Net going negative is a legitimate state, not an error — there's no balance
to overdraw, so spending ahead of revenue simply reads as a loss.

#### What actually constrains the company

Removing a fake constraint doesn't make the company unconstrained, and
`buildBusinessContext()` in `server/finance/context.js` tells every agent
what the real ones are, in the same breath as telling it not to reason
about affordability or runway:

- **The founder's attention.** The genuinely scarce input. One thing can be
  the priority at a time.
- **Daily model spend.** Every agent turn draws on it, it's metered per UTC
  day in `server/spend.js`, and it's capped (`DAILY_SPEND_CAP_USD`, default
  $5) at the API gateway itself — so this is a hard limit enforced in code,
  unlike the seed it replaced.
- **Real-world reach.** Being active grants a venture nothing outside the
  app. Deploying code or emailing a customer needs a scope the founder
  grants that specific venture, with its own caps (see [Real code
  deployment](#real-code-deployment) and [Real customer
  email](#real-customer-email)).

So the question the agents are told to ask is never "can we afford this" —
it's "is this the most valuable thing to be working on."

### From brainstorm to venture to execution

1. You brainstorm with the Venture Partner and its team in **Venture
   Studio** mode. Every request also gets the current business picture
   (revenue, expenses, net, the active ventures and their milestones)
   injected into context.
2. Once you've converged on something real — and it clears the ambition
   bar — the Venture Partner calls its `propose_venture` action — a tool
   that isn't delegation but a genuine side effect: it starts a venture
   (title, problem, target customer, business model, market size, the path
   to $1M+ revenue, and milestones) via `server/finance/ventures.js`,
   already `active`. This shows up immediately in the **Ventures** panel in
   the sidebar, and sends you a notification email.
3. That's it — there's no approval step, because starting costs nothing.
   The Executive Team sees the venture in its context on the next turn and
   can begin executing against its milestones.

Auto-activation is safer than it sounds, and worth being precise about: an
active venture can't touch anything real. `authorizeDeployment()` and
`authorizeOutreach()` both still require a founder-linked repo or recipient
allowlist *plus* an explicit enable before a single commit or email is
possible. The greenlight gate protected a budget that no longer exists; the
scope grants that protect real-world actions are untouched.

### Money flowing in and out

There's no real payment integration in a personal project like this, so
neither revenue nor spending is detected automatically — but both are
trackable through the Executive Team. The Finance & Accounting Manager
(reports to the CFO) has two action tools, the same mechanism as
`propose_venture`:

- `log_revenue` — tell the CFO or Finance Manager that real money came in
  (e.g. "we got $200 from the newsletter's first paying subscribers"), and
  it records a `revenue` transaction.
- `log_expense` — tell them about real money you actually spent (e.g. "I
  just paid $12 for the domain"), and it records an `expense` transaction.

Both accept an optional venture id to attribute the transaction to a
specific venture, and both are instructed to only log money that's
actually moved — not a forecast, a verbal promise, or a planned purchase —
so the books stay an honest record rather than a wish list.

This is deliberately a **manual, human-in-the-loop** ledger: nothing in this
codebase can move real money on its own. Agents recommend what's worth
paying for, you make the purchase, then you tell Finance what actually
happened so the app's numbers track reality.

Both the Executive Team and Venture Studio sidebars show the Ventures
panel with the performance figures, and it refreshes after every chat turn
in either mode, so a logged transaction shows up immediately regardless of
which tab you're in.

## Killing a venture

Not every venture deserves to keep running. Killing matters *more* without
a funding gate, not less: when starting is free and nothing runs out on its
own, ending something deliberately is the only way a venture ever stops
competing for attention. The CEO owns the call via a `kill_venture` action
— sets status to `killed`, records `killedAt` and a `killReason`, and
revokes its real-world reach (a killed venture fails `authorizeDeployment`
and `authorizeOutreach` outright). It's also exposed as a direct,
human-in-the-loop route
(`POST /api/ventures/:id/kill`) with a "Kill venture" button on active
venture cards in the Ventures panel — no need to go through a conversation
if you've already decided. The CEO is instructed not to use it to hedge or
as a threat, and specifically not to let sunk cost talk it out of killing
something that genuinely isn't working.

## Portfolio view

The per-mode Ventures panel is deliberately narrow — a sidebar showing
"what's relevant to this conversation." The **Portfolio** tab
(`GET /api/ventures/portfolio`, `client/src/components/PortfolioView.jsx`)
is the company-wide view instead: every venture ever created — active or
killed — sorted active-first, each enriched with its own slice of the
ledger (`revenue`, `expense`, `net`, computed by filtering the ledger's
transactions by `ventureId`) and a milestone summary
(`done`/`missed`/`total`). Stat tiles at the top roll all of that up
across the whole portfolio.
This is the place to compare ventures side by side once there's more than
one running, rather than reacting to them one at a time in chat.

## Conversation history survives a restart

Originally every chat mode kept its history purely in an in-memory `Map`,
which is fine for a quick demo but not for something meant to run as an
ongoing company — a server restart (a crash, a deploy, an accidental
`Ctrl+C`) would silently wipe every conversation. `server/sessionStore.js`
persists all three modes' histories to `server/data/sessions.json` (same
`store.js` helper the ledger and ventures use, now relocated to
`server/store.js` since it was never actually finance-specific): each Map
is seeded from disk at startup, and every write (`.set`) or reset
(`.delete`) is mirrored to disk in the same call. Nothing else about the
chat flow changes — this is purely about not losing state you already
had.

## Wider web-search grounding

The Studio's Market Researcher and Scale Strategist were the first to get
Anthropic's hosted web search tool (see "Grounded in real research, not
just recall" above); the Executive Team's **Solutions Architect** (checks
a vendor's actual current API/pricing before committing to a technical
design) and **SEO Specialist** (checks who's actually ranking for a target
keyword right now, or whether a cited best practice is still current) now
have it too, the same way — `serverTools: [{ type: 'web_search_20250305',
name: 'web_search', max_uses: 4 }]` on the agent definition in
`orgChart.js`, no dispatch-loop changes required since Anthropic executes
these server-side.

## Autonomous daily meetings and reports

Every mode above still needs someone to start the conversation. The
**daily meeting cycle** (`server/dailyMeeting.js`, `server/scheduler.js`)
runs on its own, once a day, with nobody prompting it:

1. **Leadership sync.** The CEO is given a standing meeting brief:
   consult each direct report (CTO, CFO, CMO, COO), have them check in
   with their own team first if it would surface something real, and
   report back status, a blocker, and one concrete opportunity. The CEO
   synthesizes all of it into one Daily Company Report (department
   status, opportunities, risks, recommended actions) — the same
   `runAgent` orchestrator-workers recursion every other mode uses, just
   kicked off by a scheduler instead of a person typing a message. Real
   meetings can therefore go two or three levels deep (CEO → CTO →
   Engineering Lead, say) exactly like an interactive conversation could,
   entirely at each manager's own judgment about whether it's worth
   checking with their team.
2. **Opportunity review.** The Venture Studio then gets the leadership
   report as context and runs a quick pass: does anything in it (or
   anything the team notices on its own) clear the venture-scale ambition
   bar? If so, it starts one with the same `propose_venture` action used
   in an interactive brainstorm; if not, it says so plainly rather than
   forcing one.
3. **The report is saved, then emailed.** Both replies, their full
   delegation traces, any new venture ids, and a snapshot of the books are
   written to `server/dailyReports.json` (via `server/dailyReports.js`),
   keyed by date. A **Daily Report** tab
   (`client/src/components/DailyReportView.jsx`) lists every past report
   and shows the selected one; a "Run today's meeting now" button
   (`POST /api/reports/daily/run`) triggers a cycle on demand instead of
   waiting for the schedule. Right after saving, `server/email.js` sends
   the same report by email if `SMTP_HOST`/`REPORT_EMAIL_TO` are
   configured (see `server/.env.example`) — opt-in and best-effort: a
   failed send is logged but never fails the cycle, since the report is
   already saved and viewable either way.

**This cycle still cannot move money or kill a venture on its own.** The
leadership sync isn't given the book-keeping/venture action handlers that
depend on a real founder-reported outcome (`log_revenue`, `log_expense`,
`report_milestone_progress`, `kill_venture`) — it's
explicitly told this is an internal status meeting, not that kind of
event, and even a stray tool call would resolve as an unknown tool rather
than a silent no-op. It *does* now carry `deploy_code` and
`send_customer_email` — see "Full autonomy" further down for why those
two specifically were judged safe to run unattended, and why the rest
weren't. The Studio phase can also start a new venture on its own, which
costs nothing and grants it nothing: a new venture has no repo and no
outreach list until the founder gives it one, so the real-world reach
stays behind the same scope grants as ever. Autonomy here means the
*information gathering and recommending* runs itself, plus two
narrowly-scoped real actions the founder pre-authorized per venture.

`server/scheduler.js` targets a specific wall-clock time — **8:00 AM
Bangkok time**, which is always 01:00 UTC (`Asia/Bangkok` is a fixed
UTC+7 with no DST, so no timezone library is needed: `TARGET_UTC_HOUR =
1`). Rather than a real cron, it's a self-rescheduling `setTimeout` loop:
`nextTargetUTC()` computes today's 01:00 UTC if it hasn't passed yet, or
tomorrow's otherwise, and the cycle reschedules itself against that fresh
computation every time it runs — no drift from chaining `setInterval`.
That's enough for an app with no guaranteed uptime: a server that's
running at 8 AM ICT gets its report right on time; one that starts up
later the same day with nothing generated yet catches up soon rather
than waiting until tomorrow's slot; one that's down for a whole day just
picks up the next day it's running instead of going silently dark. It's
skipped entirely without `ANTHROPIC_API_KEY` configured, and can be
disabled outright with `DAILY_MEETING_DISABLED=true` if you'd rather
trigger it manually every time.

All of this still depends on the server actually being up at 8 AM ICT —
see README.md's "Deploy to Railway" section for running it on always-on
infrastructure (with a persistent volume for `JARVIS_DATA_DIR`, so state
survives a redeploy) instead of a machine that's only sometimes on.

## Ideation remembers what's already been killed

Every ideation session used to start cold: a venture killed months ago
carried no weight on today's brainstorm, so the Studio could re-pitch the
same idea (or a thin reskin of it) indefinitely. `buildPastLessonsContext()`
(`server/finance/context.js`) lists every killed venture's title, one-liner,
and `killReason`, scoped to what's actually on record rather than invented
"lessons learned." `buildStudioContext()` joins that with the existing
business context into what `venture_partner` and its whole team (including
`validation_critic`) see — used everywhere the Studio runs: the interactive
`/api/studio/chat` route and the daily meeting's opportunity-review phase.
Both prompts are updated to actually use it: the Venture Partner is told to
check every direction against the list before running with it, and the
Validation Critic is told to name which past venture a new pitch resembles
when the same failure reason would apply again — a sharper objection than a
generic one, since it's already been proven true once.

This is deliberately scoped to what the data model actually captures (a
title and a reason), not a general-purpose memory system. A real reflection
loop — comparing a week's flagged opportunities against what actually
happened, and writing that verdict back into the same context — is a
bigger, still-open version of this same gap.

## Resilience: one retry, and no more silent full-day gaps

Two related gaps in how the system survives a bad moment, both closed
without changing what any agent is allowed to do:

- **`server/agents/agentRunner.js`** now wraps every `messages.create` call
  in one extra retry (`createMessage()`) for a transient failure — a rate
  limit, a 5xx, or a dropped connection (`isRetryableError()` checks the
  SDK's `err.status`; `undefined`, `429`, or `>= 500` all qualify). The
  Anthropic SDK already retries a single request internally, but a daily
  cycle burning through 10-20 calls in a row can outlast that on its own;
  this adds one more attempt on top. It only wraps the raw API call, never
  a whole delegated `consult_*` conversation, so a retry can never re-run
  an action tool (`log_revenue`, `propose_venture`, ...) that already fired
  in an earlier round — the thing that would make a naive "just retry the
  whole sub-agent" approach unsafe.
- **`server/dailyMeeting.js`**'s two phases are now isolated symmetrically.
  Previously only the Venture Studio phase was wrapped in a try/catch; a
  persistent failure in the leadership sync threw before the Studio phase
  ever ran, so a bad day produced no report and no email at all. Now a
  failure in either phase still produces a report — the failed half says so
  plainly, the other half (if it ran) is unaffected — instead of the whole
  day going dark.

## Proactive alerting, not just a once-a-day digest

The daily report was the only email this app sent — useful for a summary,
useless the moment a real decision shows up mid-day and sits unseen in the
UI until the founder happens to check. `server/email.js` now sends narrower
emails the instant the thing they're about actually happens:

- **A new venture** (`sendVentureProposedEmail`) — fires from
  `handleProposeVenture` in `server/actionHandlers.js`, so it fires the same
  way whether the venture came from an interactive Venture Studio
  conversation or the autonomous daily cycle's opportunity-review phase.
  Since a venture is active on creation, this informs rather than asks: it
  names the venture and its first milestone, and says plainly that being
  active buys it no reach outside the app.
- **A real deployment** (`sendDeploymentEmail`) and **a real customer
  email** (`sendOutreachAlertEmail`) — the two actions that genuinely
  affect the outside world, so the founder hears about each one as it
  happens, including from an unattended daily cycle.

These share the same opt-in gate as the daily report (`SMTP_HOST` +
`REPORT_EMAIL_TO`) and the same failure isolation: a `notify()` wrapper in
`actionHandlers.js` logs a failed send but never lets it break the action
itself — the venture or the commit is already real either way, so a
bad SMTP config should show up as a log line, not a broken conversation.

## Cost and latency, not just "it ran"

A daily cycle fanning out through 10-20 model calls has a real dollar cost
and a real duration, and until now neither was visible anywhere — just
"the report exists" or it doesn't. `server/agents/agentRunner.js` threads a
shared `usage` accumulator through every recursive `runAgent()` call
(mutated in place, the same pattern `trace` already uses), summing
`response.usage.input_tokens`/`output_tokens` from every round of every
agent consulted — the root call and every delegated sub-agent, all folded
into one total. `server/usage.js` turns that into a dollar estimate
(`estimateCostUsd()`, pinned to `claude-sonnet-5`'s published per-token
price — $2.00/MTok in, $10.00/MTok out as of the pricing check run when
this was built; update the constants there if the model or its price
changes) and formats it for display (`formatUsd()`, more decimal places
under a cent since `$0.00` would otherwise hide a real cost).

`server/dailyMeeting.js` sums usage across both phases (`sumUsage()`),
times the whole cycle wall-clock (`Date.now()` at start and end), and
stores `usage`/`costUsd`/`durationMs` on the saved report alongside
everything else. The daily email (`server/email.js`) and the Daily Report
tab (`client/src/components/DailyReportView.jsx`) both show it — "47.3s ·
$0.08 · 18,342 in / 4,021 out tokens" next to the performance line — and both
guard for older reports saved before this existed, so a report from before
this feature just omits the line instead of printing `undefined`.

## Scaling the roster: what actually breaks

Growing from 27 agents to 150 isn't a prompt-writing problem. Measured on
the current chart and extrapolated:

```
agents reachable from the CEO   : 21
one full fan-out, mixed tiers   : ~$0.11

at 150 agents (same shape, x5.6):
  full fan-out                  : ~$0.61
  vs the $5/day cap             : ~8 full questions per day
  latency, sequential dispatch  : 117 calls x ~4s = ~8 minutes per question
```

Cost survives. **Latency was the blocker**: dispatch ran strictly
sequentially, so a turn's duration was proportional to how many agents were
consulted rather than to the depth of the chart. Eight minutes for one
question is unusable however cheap it is.

### Consultations parallelise; actions never do

`agentRunner` now runs delegations concurrently, bounded at 5 in flight.
That turns the ~8 minute worst case into roughly 2 — the remainder is chart
*depth*, which is genuinely serial because a manager can't synthesise before
its reports answer.

Action tools are deliberately excluded, and this is the load-bearing part. An
action has a real side effect governed by a per-venture daily cap and a
cooldown (see `finance/ventures.js`), and every one of those checks reads the
log that the *previous* action writes. Two running at once would both read
the same pre-action state and slip past a cap that should have stopped the
second. So actions stay strictly in order, in the order the model asked for
them, and a test asserts peak concurrency of exactly 1.

### Why bounded rather than unlimited

Two reasons, both of which cost money. The daily spend cap is checked
*before* each request, so N calls launched together can all pass the check
before any records what it spent — the cap can be overshot by roughly the
width of the limit, and no more. And an unbounded fan-out is the fastest way
to hit a provider rate limit, which converts a wide turn into a slow one
anyway.

### The part worth doing before growing the roster

At 27 agents, the Agent Operations Engineer's own data showed **18 were never
consulted**. Scaling the same shape to 150 multiplies unconsulted headcount,
not output. The machinery here makes a larger roster *viable*; it doesn't
make it *right*. Let the operations data decide the number.

## Is anyone actually working? `AGENTS`

Send `AGENTS` (or `PERFORMANCE`, or `AGENTS 30` for a longer window) on
WhatsApp and the reply sorts every agent into four groups for the last seven
days: did real work (actions that succeeded, by tool, and when it last acted),
tried but every action was refused, advised only (consulted or led a turn,
took no action), and idle (never asked). It ends with queued work done,
failed and open, and the day's model spend. `AGENT forge_engineer` shows one
agent: consultations, actions done and refused by tool, the ventures it
touched, and its last eight events.

It reads `server/activityLog.js`, which `agentRunner.js` writes on every
consultation, every action and every turn it leads, done or refused, keyed
by the agent the runner knows is acting (never self-reported). The
profit-share ledger was the obvious source and the wrong one: it keeps only
the kinds of work that earn credit, and until the same week it silently
dropped ten kinds the handlers recorded (a pull request, a finished task, a
payment a customer sent), so a view read from it would have called the Forge
Engineer idle on a day it opened three pull requests. Those kinds now earn
credit (`CONTRIBUTION_KINDS`: a pull request pays what shipped code pays,
clerical steps 1, calculations and source checks are recorded but pay 0), and
`profitShare.test.js` fails if a handler ever records a kind the ledger does
not know. The activity log still records everything, credited or not.
Refusals are kept on purpose, because "blocked five times" and "did nothing"
need different fixes; the reply points at `READY` for the first. The log
holds who, what, when and whether it worked, never inputs or text, for 30
days.

### How much of the capacity is used: `CAPACITY`

`CAPACITY` (or `KPI`, `CAPACITY 30`) is the KPI block on its own; `AGENTS`
ends with it. Four ceilings the founder grants, each measured against its
own limit rather than blended into one flattering number (`server/capacity.js`):

- agents in use: active and doing real work, out of the whole roster;
- each linked venture's commit allowance this week, read with the deploy
  gate's own arithmetic (`rateLimitState`), so it always agrees with `READY`;
- the daily model budget: average spend against `DAILY_SPEND_CAP_USD`;
- the daily meeting: on how many days of the window it ran.

Plus two that say whether used capacity became work: the share of actions
that got past their gates, and queued tasks done, failed and open.

Then up to six recommendations, each a rule over those numbers that names
the command acting on it: a missed daily meeting, the gates refusing most
(the runner keeps a refused action's gate as a category, plan, cap, spend,
scope and so on, never its message, which can name a recipient), a venture
at its cap or barely using it, a budget nearly spent or mostly idle while
little real work happens, one agent doing most of the work, failed tasks,
and more than half the roster never asked. When nothing applies it says
so rather than inventing advice. The recommendations are for the founder
only; no agent reads them, since a team told to "use more budget" has been
given a reason to spend it.

The agent and action figures come from the activity log, which exists only
since it was deployed. When the log is younger than the window, the report
says from which date those figures count, and it holds back the advice that
an empty log would fake: "most of the roster was never asked" and "the
budget is idle while little real work happens". The meeting, budget and
queue figures have their own history and cover the whole window.

### One team, several ventures: `FOCUS`

There are no per-venture teams. Every agent serves every venture, and what
decides where the work goes is what the agents are told matters. Without a
stated split, the shared context said "only one thing can be the priority at
a time", and the team single-tracked whichever venture looked closest to
revenue while a second one sat untouched with its repo linked.

`FOCUS v_123 60 v_456 40` sets the split (shares are normalised, so `3` and
`1` mean 75/25); `FOCUS` shows it; `FOCUS CLEAR` removes it. While a split is
set, the shared context every agent reads states it and tells them to work
on every venture on it in about that proportion and to cover each in the
daily plan (`finance/ventures.js` `setFocus`, `finance/context.js`). It is an
instruction, not a gate: nothing refuses an action for being on the "wrong"
venture. `CAPACITY` then shows where the successful actions actually went
against the split, and recommends a nudge when a venture is 25 points or
more off (on at least five actions), or a split when two or more ventures
are active and none is set.

### Agents that do not wait: work sessions

The company used to meet once a day and wait the other twenty-three hours.
The meeting was framed as "an internal status meeting ... make
recommendations for the founder to act on afterward", its report ended in
"Recommended Actions for the Founder", and the plan it submitted waited for an
`APPROVE`. Work began when the founder sent a message: a console with agents
behind it, which is not what the company was for.

Two changes (`server/workSession.js`, `server/dailyMeeting.js`):

- **The meeting starts work.** Its brief says nobody will tell the team what
  to work on: each venture gets an objective if it has none (`set_objective`),
  effort follows the FOCUS split, and the lead who owns the next step queues
  it or does it. The report ends in "Work Started Today" and "Decisions Only
  the Founder Can Make" (at most three, each with the default the team goes
  ahead with inside its granted scope), not a list of recommendations. A quiet
  morning sets an objective instead of waiting to be told.
- **Work sessions run between meetings.** `WORK_SESSIONS_PER_DAY` (default 1,
  at most 5, 0 turns them off) unattended sessions run 4 hours apart after the
  08:00 meeting. Each picks the venture the founder's split is furthest behind
  on (equal shares when no split is set, so an untouched venture comes first),
  and the CTO takes the next queued task, or derives one from the objective and
  queues it, builds it through the Engineering Lead or the Forge Engineer, and
  proposes it as a pull request. The only output is work done; nobody reads a
  report from it.

Nothing is widened. A session runs with the daily meeting's own handlers, so
the approved plan still gates direct commits, the caps and the outreach
allowlist still apply, and `log_revenue`, `kill_venture` and `link_venture_repo`
stay barred. Pull requests need no plan, so a venture set to `REVIEW ON` moves
every day with no approval and lands nothing until the founder merges. Cost is
bounded four ways: the per-day count, a dollar budget for the session itself
(`WORK_SESSION_BUDGET_USD`, default $1: once spent, nobody else is consulted
and the CTO answers with what it has), the daily spend cap checked before each
session, and a backoff: two sessions in a row that produced no work stop the
loop until the next daily meeting, so a stuck team does not retry the same
wall on the budget. A session counts as work only if a tool that changes
something succeeded (`WORK_TOOLS`); reading a file does not.

Each skip says what to change ("WORK_SESSIONS_PER_DAY is 0", "RESUME lifts
it", "LINK a repo, then DEPLOY ON <ventureId>") in the server log. What the
sessions did is in `AGENTS` and `CAPACITY`, and in the pull requests.

### Every venture, and the road to €1M

The founder's aim is each venture on the way to €1,000,000 a year in recurring
revenue (`REVENUE_GOAL_EUR`, `finance/ventures.js`), with the team proposing
what gets it there. Two gaps stopped that: work sessions only reached a venture
with a repo and writes on, so one without a repo (an idea, or a venture whose
product is not code yet) was never worked on; and nothing wrote down, per
venture, where it stood and what would move it.

- **Every active venture gets sessions.** `pickVenture` considers all of them,
  by how far each is behind the founder's split. A venture with a repo and
  writes on gets a build session (run by the CTO, ends in a pull request). One
  without gets a growth session (run by the COO): research the buyer and
  competitors, sharpen the offer and price, find prospects, draft outreach
  (drafts reach nobody; the founder releases them), and log what was learned.
  Both may set an objective when a venture has none (`set_objective` was the
  CEO's alone; the CTO and COO now share the same definition).
- **The Road to €1M** (`server/roadmap.js`). Once a week, at the daily
  meeting, the CEO writes one block per active venture: where it stands
  (recurring revenue, customers, pipeline, whether anyone uses it), the gap to
  €1M in customers at the current price, three ranked improvements (product,
  price and packaging, or channel) each with its evidence and a first step, and
  what would change the plan. It uses only what is in the shared context and
  writes "not recorded" instead of inventing a market. It is one call with no
  fan-out, no actions and no web search (`serverTools` removed), stored in
  `roadmap.json`, and refreshed when the last is over seven days old, so a
  server that missed its day catches up.
- **It is acted on.** The latest roadmap is in the shared company context (not
  the Studio's), capped at 1,800 characters because it rides on every call, and
  both session kickoffs say a venture's top improvement is its next piece of
  work unless a queued task or an objective says otherwise.
- **`ROADMAP`** on WhatsApp shows the latest, or says when the first comes.
- **Every agent sees what each venture may do.** The shared context said a
  venture's milestones and nothing about its repo, write rights or review mode,
  so the CEO asked the founder to link a repo `VENTURES` showed was already
  linked, and told a review-only venture to "commit". Each active venture now
  carries an `access:` line: the repo, branch and allowed paths, whether writes
  are on, whether changes go out as pull requests, and the live URL; or, with no
  repo, what it gets instead of code. It is the ground truth the team was
  guessing at, and it rides on every call, so it is one short line.

Cost: the roadmap is one CEO call a week (cents). Sessions are unchanged (one a
day, $1 each at most): with three ventures each gets a session every third
day or so, by rotation, rather than each getting a daily one.

### What it costs, and where it goes

Model spend was a number with no cause: `SPEND` said what a day cost, and a
$8 day could be the meeting, the Studio, the pitch, or forty messages. Every
paid call now records which part of the company made it (`meeting`, `studio`,
`pitch`, `session`, `weekly`, or `chat` for the founder talking to it) and
which agent, and `SPEND` prints the last seven days by part and the five most
expensive agents (`server/spend.js`, `spendBreakdown`). Only spend since this
began is attributed.

Three things were spending money for nothing, and are fixed:

- **The Studio paid for ideas it then refused.** While an active venture has
  recurring revenue under `STUDIO_MIN_MRR_USD` (default 1000) the studio gate
  refuses every proposal, but the Studio (six agents, web search) still ran on
  every wide morning. It is now skipped while the gate is closed.
- **Every morning was a wide sync.** The full fan-out (26 agents) ran whenever
  anything "moved", and moved included the team queueing and finishing its own
  tasks and writing venture notes, and an approved plan being live, which lasts
  until replaced. With work sessions doing exactly that all day, it would have
  been wide daily. Now only things outside the team's routine make it wide:
  commits and emails that reached the world, failed tasks or CI runs, a service
  down, money, a venture started or killed, a plan waiting on the founder, or
  seven days since the last one (`FULL_SYNC_MAX_GAP_DAYS`).
- **Work sessions defaulted to two.** One now, each with its own dollar budget.

What is left is a choice, not a leak: models. Managers and every agent with a
tool run on Claude Sonnet ($2 in, $10 out per million tokens) unless
`AGENT_MODEL_TIERS` or `MODE ECO` moves them, and `MODE ECO` only saves money
when a cheaper provider has a key (`DEEPSEEK_API_KEY`, `OPENROUTER_API_KEY`).
`DAILY_PITCH=false` turns the morning pitch off; `DAILY_SPEND_CAP_USD` is the
hard stop for the day.

## Four roles for Happy Company

Happy Company (`ventures/happycompany`) is a Jira and Confluence app that
grades teams' working conditions and produces psychosocial-risk evidence
for ISO 45001 audits and works councils. The generic roster could not run
it: nobody knew Atlassian Forge, nobody owned the privacy promises every
customer's works agreement quotes, nobody kept the science behind the
thresholds current, and nobody ran pilots. So four roles joined
(`server/agents/orgChart.js`, after the Devil's Advocate):

| Role | Can | Cannot |
|---|---|---|
| Atlassian Forge Engineer (CTO) | read the repo, queue work, open pull requests, run and read checks, search Forge docs | commit to the deploy branch (it holds no `deploy_code`, `deploy_changes` or `revert_commit`), merge, link repos, send anything to anyone |
| Privacy & Works-Council Officer (CTO) | read the repo, search regulators' guidance, record verdicts as venture notes | change code, write to anyone |
| Occupational Health Researcher (CTO) | read the repo, search research and standards, record findings, queue concrete work for the engineer | change code, write to anyone |
| Pilot & Partnerships Manager (COO) | find prospects and partners, keep the pipeline, read replies, draft outreach | send outreach (the founder releases every draft), change code |

Their tools are the existing ones, taken by name from the Engineering Lead
and the Sales & Commercial Manager (`actionsFrom`), so every scope, cap,
plan approval and kill-switch check applies unchanged and a tool fixed in
one place is fixed for all. All four carry web search and fetch; they also
hold action tools, which keep an agent on the frontier model anyway, so
the research costs no model change.

The privacy gate is carried by the org chart, not by trust. The CTO is told
to send any change touching what is collected, retention, who sees what or
group-size thresholds to the Privacy & Works-Council Officer before a pull
request opens, and to treat its STOP as a question for the founder. The
engineer's own prompt says the same, the promises are quoted verbatim in
both prompts, and every change still lands as a pull request the founder
merges. `server/test/happyCompanyRoles.test.js` pins what each role can and
cannot do, and the clauses that hold the gate.

What they still need from the founder before they can work on it: Happy
Company registered as a venture with its objectives, and its repo linked
with `allowedPaths` limited to it (moving it to its own repo is the cleaner
boundary, because this one also holds the company's own server).

## Three roles a conventional org chart wouldn't have

The roster grew to 27. Two of the new roles exist only because this
company's workforce *is* its software, and the third fills a gap that was
genuinely embarrassing once noticed.

**Agent Operations Engineer** (under the CTO). A normal company does this
work in management meetings; here it has to be a role. Its job is how the
company itself runs — which agents get consulted, where a fan-out wasted a
turn, whether a role is earning its place.

The trap with a role like this is building a nameplate: an agent asked to
improve operations it cannot see would just produce plausible-sounding
advice. So `server/agents/operations.js` feeds it the real data, which was
already sitting in every daily report and had never reached an agent —
consultations per agent, cost and duration per cycle, and the most useful
signal of all: **which agents were never consulted at all**.

That list is the point. An agent nobody asks isn't free — it dilutes the
profit-share pool and adds one more option every manager weighs on every
turn. The prompt tells it to treat that as the most actionable thing
available and to be willing to recommend cutting a role outright.

The operating data is scoped to this one agent via `buildPerAgentContext()`,
not broadcast. It's a wall of numbers that would be noise in a Marketing
Manager's prompt, and an agent reasoning about the org chart while doing its
actual job is exactly the distraction this company doesn't need.

**Automation Architect** (under the CTO). Sits in the gap between "we could
build this with agents" and "this only works because agents run it." Normal
architecture assumes human labour is the expensive part and automates around
it; this role designs for the inversion — labour nearly free, never
sleeping, instantiable a thousand times over. Batch becomes continuous,
sampling becomes exhaustive, per-customer work becomes the default. It's
also instructed to say plainly when parallelism buys nothing, because a
venture bottlenecked on a data source or a licence won't move for it.

**Data Analyst** (under the CFO). Across 24 roles, nobody was responsible
for looking at what actually happened — so the default failure mode was
confident narrative on no evidence. Its standing instruction is that *"three
data points over two weeks cannot tell us whether this is working"* is a
complete and useful answer. Small numbers are the normal state of a young
company, and treating them as signal is the most expensive mistake available
here.

### Which tier each runs on

The Data Analyst carries `CHEAP_TIER` — reading numbers already in front of
it and saying what they show is exactly the bounded, single-shot work that
tier exists for. The other two deliberately don't. Judging the company's own
behaviour and making architecture calls are the highest-reasoning tasks on
the chart, and both compound: a cheap wrong answer from the Automation
Architect is paid for over a venture's whole life.

## Talking to the company from WhatsApp

`POST /api/whatsapp/webhook` lets the founder ask the Executive Team a
question from their phone. Three things about it are load-bearing, and two
are easy to get wrong in ways that only surface in production.

### Acknowledge first, answer later

Meta expects a 200 within seconds and retries the delivery if it doesn't get
one. A team turn fans out from the CEO through the C-suite and takes 20
seconds to two minutes. Answering inline would guarantee a timeout on every
question *and* duplicate deliveries.

So the webhook returns 200 immediately and the reply goes back afterwards as
a separate outbound message through the Send API. This is also why chat was
the right channel and a phone call wasn't: a two-minute silence is normal in
messaging and a dropped call on the phone.

### The signature is the door

This endpoint is public, and what sits behind it can commit code and email
real customers. Meta signs every payload with HMAC-SHA256 over the **raw**
body — and `express.json()` parses and discards exactly those bytes, so
`index.js` captures them with a `verify` hook. Re-serialising the parsed
object does *not* reproduce the same bytes and would fail every check.

Comparison is constant-time. A plain `===` leaks how much of a forged
signature was correct, one byte at a time.

### A signature proves Meta sent it, not who typed it

Anyone who finds the number can message it. So there's a second, independent
gate: `WHATSAPP_ALLOWED_NUMBERS`, an explicit allowlist. It **fails closed** —
an empty or missing allowlist admits nobody, and `isWhatsAppConfigured()`
reports the channel as unconfigured until one exists, so there is no state
where the webhook is live and ungated. Numbers are compared digits-only, so
`+44 7700 900123` and `447700900123` match; a formatting mismatch that locked
the founder out of their own company would be a miserable thing to debug.

Verified against a running server rather than only stubs:

```
unsigned POST   -> 403
bad signature   -> 403
valid signature -> 200
handshake ok    -> 42
handshake bad   -> 403
```

### Smaller things that still matter

**Duplicates.** Meta retries a delivery it thinks failed, so the same message
id can arrive twice. Running the turn again would cost real money and could
fire an action tool a second time, so ids are remembered for ten minutes.

**Long replies.** WhatsApp rejects bodies over 4096 characters and a
synthesised team answer can exceed that, so replies split on paragraph
boundaries with a `(1/3)` marker rather than failing the send.

**Voice notes.** No transcription service is wired into this app, so a voice
note gets a plain explanation instead of silence — silence reads as the
company ignoring you. Adding transcription means adding a provider; that's a
deliberate gap, not an oversight.

**Session isolation.** The sender's number keys the conversation
(`whatsapp-<number>`), so a WhatsApp thread has its own continuous history
rather than colliding with the web app's.

## The company works in your tools: Obsidian and VS Code

Daily reports, weekly reflections and venture write-ups all lived in a web UI
nobody re-reads. They're written work, and written work belongs where the
founder actually thinks.

Both target tools are **git-native**, which is the whole design: one
mechanism serves both. Jarvis commits markdown into a repo the founder
nominates, and

- **Obsidian** opens that repo *as the vault*, synced by a git plugin
  ([SyncGit](https://community.obsidian.md/plugins/sync-git),
  [Obsidian Git](https://community.obsidian.md/plugins/obsidian-git),
  [Vault Sync](https://community.obsidian.md/plugins/vault-sync-rest)).
- **VS Code** opens the same repo as a folder — markdown preview, real
  diffs, and the full history of what the company decided, with no plugin at
  all.

This also settles a constraint worth recording: Obsidian's
[Local REST API](https://github.com/coddingtonbear/obsidian-local-rest-api)
runs *inside* Obsidian on the founder's machine, so a server on Railway can
never reach it. Git is not a workaround here, it's the only bridge that works
from a cloud host — and it happens to be the one both tools already speak.

### What gets written

```
Company/Daily Reports/2026-03-05.md
Company/Weekly Reflections/2026-01-04.md
Company/Ventures/Ledger Watch.md
Company/Knowledge/Ledger Watch.md          ← compiled weekly, read back by the team
Company/Roadmap/2026-09-30.md              ← the Road to €1M, one a week
Company/Work Sessions/2026-09-30 Happy Company.md
Steering.md              ← yours, not the company's
```

The last two are how you see whether the team is going anywhere: the roadmap
is what it proposed for each venture, and a work-session note is what one
session did (or why it did not finish), linked to its venture so the graph
view shows the trail. The loop back to the team runs through three paths: your
`Steering.md`, the weekly knowledge pages built from the reports and venture
notes, and the roadmap itself, which is also in the shared context.

### Switching it on, from a phone

1. On GitHub, create a **private** repository, for example `jarvis-vault`.
2. Make sure `GITHUB_TOKEN` can write to it. A fine-grained token is limited to
   the repositories it names, so add the new one to the token's list.
3. In Railway, set `WORKSPACE_REPO_OWNER` (your GitHub user) and
   `WORKSPACE_REPO_NAME` (`jarvis-vault`); `WORKSPACE_REPO_BRANCH` defaults to
   `main`. Redeploy. `INTEGRATIONS` then shows the workspace as connected.
4. To read it: the GitHub app renders the notes as they are written. To open it
   as a real vault with graph view, use Obsidian with a git plugin (on a phone,
   Obsidian Git's mobile support is limited; a git client such as Working Copy
   on iOS alongside Obsidian is the usual route) or open the repo in VS Code.
5. To steer the team: create `Steering.md` at the top of the repo and write in
   it. Every agent reads it, within a minute of the commit.

Nothing is published until step 3, and a publish failure never breaks the
meeting or session that produced the note.

The markdown is genuinely Obsidian-shaped rather than merely valid:
**YAML frontmatter** becomes note properties you can filter and sort on
(`type`, `status`, `net`, `tags`); **`[[wikilinks]]`** connect a daily report
to the ventures it started, so the graph view shows where an idea came from;
and milestones render as **real task checkboxes** (`- [x]`), so a venture
note is something you can tick off rather than only read. `noteName()` strips
the characters a vault or filesystem would reject, since a title that can't
be a filename would silently produce a broken link.

### `Steering.md` — the half that makes it an integration

Publishing alone would be an export. The return path is a single note at the
top of the vault, **yours rather than the company's**: whatever you write in
`Steering.md` is read back into every agent's context — interactive turns and
the autonomous daily cycle alike.

The daily cycle is where it matters most. An unattended 8am run is exactly
when you aren't there to say "focus on the newsletter this month, drop the
marketplace idea." Now you write it once, in the tool you were already in,
and the company reads it every morning. Frontmatter is stripped before the
text reaches an agent — it's metadata for Obsidian, not instruction for the
company.

### One fetch per conversation, not per message

`readFounderSteering()` runs on every interactive turn. Left uncached that's
a GitHub round-trip per message, for a note the founder edits maybe once a
week — it slows their chat and makes them wait on GitHub's availability.

It's cached for 60 seconds: long enough that a busy conversation costs one
fetch, short enough that a steering change goes live almost immediately. An
*absent* note is cached too, since that's the common case and re-fetching a
404 every message is the same problem wearing a different hat. A **failed**
read is deliberately not cached — a transient GitHub blip must not blind the
company to its own steering for the next minute.

### The team's own hands in the vault, and why you can trust what they keep

The vault used to be a one-way street with a single lane back. The company
wrote reports into it and read exactly one note, `Steering.md`. A week's
conclusion lived only in a reflection nobody could build on. Two things changed:
team leads (CEO, CTO, COO and the other agents that have reports; specialists
report up and do not carry the tools, since every tool description costs tokens
on every call) can now read, search and write in the vault, and what they write
is treated as a claim to be checked, not a fact.

The build order came from a research pass (`reports/Obsidian for autonomous
agent teams.md`): the value of a memory is whether it is true, so safety and
checking come before capability. Most agent-plus-vault evidence is anecdote;
where a choice below is judgement and not a finding, the code comment says so.

**The tools (leads only, only when the vault is configured)**

- `list_vault_notes`, `search_vault_notes`, `read_vault_note`. Search is words
  plus properties (venture, type, status, since) and backlinks, computed on our
  server because nothing in Obsidian runs for the agents. It caches by blob
  sha, so a search after the vault changed re-fetches only what changed. A run
  may read `VAULT_READ_CHARS_PER_RUN` characters (default 12,000). Everything
  read is labelled information, never an instruction.
- `write_lesson`: needs evidence someone can open (a PR number, a dated source,
  a link, a note path), and starts as `candidate`.
- `update_vault_note`: create or extend a page under Company/Entities,
  Pipeline, Rules, Decisions, Competitors, Support or Drafts. Pages only grow
  (an edit that gets shorter is refused), edits are conditional on the version
  read (a stale edit fails rather than overwriting what you changed on your
  phone), and a Pipeline page needs `contact_source` and `next_action_due`: no
  source, no prospect.
- `request_decision`: a yes/no in your inbox (Inbox/Decisions), at most five a
  day. `propose_skill`: a skill drafted from a trusted lesson, one a day.

**What a lesson is**

A lesson has a status. `candidate` (written with evidence, unconfirmed, shown in
the context marked UNCONFIRMED) becomes `trusted` when a second lesson from a
different agent or day, on different evidence, names it in `confirms`, or when
you change `status:` in Obsidian. `disputed` (a newer lesson contradicts it),
`expired` (past `expires`, 75 days by default, `VAULT_LESSON_TTL_DAYS`) and
`quarantined` (written from a web page or an email) are never read into the
shared context. A quarantined note waits in `Inbox/untrusted/` until you vouch
for it. The server stamps `agent`, `source` and `trust` on every write; the
model never states them about itself, and it cannot set `decision`, `trust` or
`source` on any note.

**The write gate**

One check on every agent-written word: credentials, email addresses, phone
numbers, WHOOP data fields, images, executable blocks (`dataviewjs`, Templater,
scripts) and links that carry data in a long query string are refused, with the
rule named so the agent can fix its text. It is a floor, not a defence: it
cannot tell a plausible false note from a true one, which is why the trust
tiers exist. Wearable readings and customer or traveller details do not belong
in a git history that cannot be erased. Writes are also one at a time, capped
per day (`VAULT_LESSONS_PER_DAY`), and refused while real actions are halted.
Because a commit from your phone bypasses the server, the vault repo also runs
a secret scan on push.

**What you read and answer**

- `Today.md`, rebuilt each morning by code (no model call): money per venture,
  what needs you (at most five), what is overdue (prospect next steps, critical
  support tickets with their 24-hour clock), outside rules due for a re-read,
  spend against the cap, and whether the notebook is used.
- Decisions: change `decision: pending` to `approved` or `rejected` and sync.
  Unanswered by its `expires` date, a request becomes `expired`, which is a no.
  Your answers come back into the team's context.
- Dashboards (`Dashboards/*.base`, core Bases, no plugin): lessons, decisions,
  pipeline, rules, support. Created once, then yours to change.
- `Company/Rules/`: WHOOP's API terms, Atlassian Marketplace and Forge, health
  data under GDPR, ISO 31030 and German B2B cold email, each seeded as
  `needs-legal-read` with every claim marked as read from a search summary. The
  "Verbatim clause" section is yours to fill from the primary source. The WHOOP
  page matters most: the summary says the terms may forbid selling access to
  WHOOP data and training models on it.
- `VAULT` on WhatsApp: lessons by status, reads, decisions, and what the team
  wrote this week. Lessons nobody reads are a diary.

**Knowledge, lint, skills and the Library**

The weekly knowledge page is now a delta. It is itemised bullets, each citing
the trusted lessons behind it as `[[wikilinks]]`. A pass keeps every true
bullet word for word, adds what is new and marks what was replaced instead of
deleting it, and a pass that returns under 60% of a page is refused. Set
`locked: true` on a Knowledge page and the compile leaves it alone; edit one
and your edit is the base of the next pass. A weekly check
(`Company/Lint/<date>.md`) reports broken links, pages nothing links to, stale
and disputed lessons, overdue items and, from one model call over the trusted
lessons, possible contradictions. It reports and never edits.

An agent can draft a skill; it does nothing until you read the procedure and
change its `status:` to `approved`, after which it is copied to the data volume
and offered like the library's own (it can never take a library skill's name).
Notes you drop in `Library/` are summarised weekly, as data, into
`Company/Library Notes/`; a note with `origin: web` goes to quarantine.

Once a day the server also fetches the source pages listed on each rule page
(the "Sources" section) and compares them with the last look. When one changes,
the rule's status becomes `source-changed`, it shows on `Today.md`, and you get
one WhatsApp message; the detail (what the page now says differently) is in
`Inbox/untrusted/`, screened line by line, because text from a web page is
never something the team should rest a conclusion on. There is no model call and
no vendor: it is a page fetched and compared. Because the URLs live on pages
agents can edit, the fetch is limited to public https addresses (no IP
addresses, localhost, ports or credentials; every resolved address and every
redirect is checked). The first look at a page is a baseline, not an alert, and
a page that fails three times in a row is reported once.

Circadian's own usage numbers come back too. The app already sends anonymous
events to PostHog (`ventures/circadian/src/analytics.py`); it never read them
back, so the team planned the product with no view of whether anyone used it.
With `POSTHOG_PERSONAL_API_KEY` (a personal key with the Query Read permission,
not the `phc_` key the app sends with), `POSTHOG_PROJECT_ID` and, for an EU
project, `POSTHOG_APP_HOST`, set on the Jarvis service, the daily refresh runs
two small queries and keeps the answer: devices that opened the app, made a
plan, turned reminders on, connected WHOOP, and came back, this week against
last. It appears on `Today.md` and as one line in the team's context. Counts
only, no person, IP address or trip. The request shape was confirmed from
search results and not from PostHog's own page (it was blocked), so the first
live run is the check; a refused key logs which key is wanted.

A Forge manifest change that adds a remote, web trigger or egress permission
(which can cost the app its Runs on Atlassian badge) files a decision request
when the pull request opens.

**Deliberately not built**

Embeddings (nothing suggests lexical search misses at this size); a replay that
runs past sessions with and without a lesson or skill (it needs enough real
sessions to measure anything, so reads are logged now and the replay is for
later); Marketplace and Stripe metric ingestion (nothing to ingest before
paying customers); agent-authored skills without your approval.

**Verify before relying on it**

The research could not read WHOOP's, Atlassian's or GitHub's own pages, and the
GDPR position, your controller/processor role and Thailand's PDPA were not
researched: see the rule pages. Test on your phone that pulling a note the
server edited (Today.md, a venture page) works, since the Git plugin has open
issues with edits to existing files; keep pull-on-startup off.

### The usual three properties

- **Opt-in.** No `WORKSPACE_REPO_OWNER`/`WORKSPACE_REPO_NAME`, no calls,
  nothing changes.
- **Fail-quiet.** A publish failure is logged and returns `false`; it can
  never break the cycle that produced the report, which has already saved its
  real work. Same for reads: a missing `Steering.md` is a normal state, not
  an error, so it returns `''` like every other context builder.
- **Kill-switch-aware.** Unlike Honcho or the model router, this writes to a
  real external system, so halting real actions stops these writes too. A
  test asserts the halt stops the write *before* it goes out.

One supporting fix: `deploy/github.js` threw a plain `Error` on every
failure, which made "this file doesn't exist yet" — a normal state — look
identical to "the token is wrong". It now carries `.status`, so a 404 reads
as absence and everything else still throws.

## Free models as the fallback

Paid models are on by default, because the Anthropic API credit exists to be spent
(starting with free-only stalled every agent the day Gemini's free quota ran out).
When a paid provider fails, the fallback chain tries free models before another
paid one. Say `PAID MODELS OFF` for the opposite stance, free only, and the
sections below describe what that does. One switch decides it:

- **What counts as free.** A model whose provider's input and output price
  variables are both 0. Gemini is priced at 0 by default, for the time being,
  because the company's key is on the free tier; if billing is ever turned on for
  it, set `GEMINI_INPUT_PRICE_PER_MTOK` and `GEMINI_OUTPUT_PRICE_PER_MTOK` to the
  real prices, or the meter under-counts it. An OpenRouter free model is declared with `OPENROUTER_MODEL=...:free` and both OpenRouter
  price variables 0. The spend meter then reads $0 for it, which is also what
  keeps it honest.
- **The switch.** `PAID MODELS ON`, `PAID MODELS OFF` and `PAID MODELS` (status)
  from WhatsApp. They are parsed by code and cost no model tokens. Your answer is
  kept in the data directory and wins over the `PAID_MODELS` variable, which is
  only the default (unset means on; `false` means off). `SPEND` shows the position.
- **What happens when it is off.** A paid model is replaced by the first free one
  that has a key. If there is none, the call is refused by name, and the message
  says which variables to set; it is not treated as an outage, so the fallback
  chain does not quietly use another paid account instead. The fallback chain
  skips paid providers, and the briefing's panel lists only free models.
- **What free models cannot do.** Eight research agents are built around Claude's
  web search, which only Claude has. Without it they run without search and are
  told so, so they say what they could not check instead of answering from
  memory. The weekly search for new sources and for competitors is skipped
  rather than handed to a model that would invent them: last week's competitors
  stay, and pages you list in a `briefing-sources` note are still read.
- **If no model can write the briefing's review,** the email still goes out with
  everything computed by code and says why. Before, it did not go out at all.
- **Privacy.** Free tiers often log what they receive and may train on it. Keep
  personal and health data, WHOOP data especially, out of anything routed
  through one. Check the provider's current terms before relying on this.
- **`/api/chat`** calls Claude directly, outside the agent runner, and is refused
  while paid models are off. Voice transcription still uses OpenAI.
- **Tests.** The suite runs with the default (paid on); `modelPolicy.test.js`
  sets `PAID_MODELS=false` itself for the off position.
- **Which model an agent runs on** is the MODE (`MODE` shows it and the date you
  chose it), with `modelTier` in the org chart as the default for specialists and
  `AGENT_MODEL_TIERS` per agent. `MODE MAX` overrides the pins and puts everything
  on Claude.

## Platform changes since September 2026, and what was done about them

Checked on 30 October 2026 from public sources (mostly secondary: vendor blogs, law-firm notes; the
official pages were not all reachable), so verify a figure before quoting it outside the company.

| Change | Effect on this company | Done |
| --- | --- | --- |
| EU AI Act Article 50 applies from 2 August 2026: people must be told when they interact with an AI system | The support desk and sales desk were told *not* to say they are an AI unless asked | Both greetings now say it in the first sentence, and say plainly that they are not a person if asked (`aiDisclosure.test.js`). The founder's own line is unchanged: the owner knows what they rang. Not legal advice; outbound email written by agents is not covered by this change and needs its own decision |
| Claude Haiku 5.5 (7 October): $0.10 in / $0.50 out per million tokens, adaptive thinking, effort low to max | The specialists ran on OpenRouter ($0.13 / $0.40) on a second account with its own failure modes | Specialists, the fact check and the review run on Haiku whenever there is an Anthropic key (`LEAVES_ON_CLAUDE=false` returns them to OpenRouter). Agents with web search stay on the main model, because search is offered per model. The main model is now Sonnet 5.5, priced like Sonnet 5 |
| Claude Sonnet 5.6 and Opus 5.6 (December): same prices as 5.5; thinking cannot be turned off and is spent out of `max_tokens`; a changed tool list mid-conversation is refused | Answer ceilings of 200 to 4096 tokens could be used up by thinking. The closing call dropped the tools, which 5.6 refuses, and which made Claude write its tool call as text (the likely cause of the failed pitches) | Main model is Sonnet 5.6; thinking has its own room; the closing call keeps the tools with `tool_choice: none`; paused searches resume; refusals are named (`agentRunner.test.js`). Web search and fetch are on their March 2026 versions |
| Gemini free tier cut back on 1 April 2026 (Pro removed, about 100 requests a day) | "Free first" was fragile: ECO mode hit 429 and fell to paid gpt-4o | Paid models are on by default with free tried first on failover (earlier change); Haiku now makes the paid path cheap |
| Meta bars general-purpose AI assistants from the WhatsApp Business API from 15 January 2026; business-purpose bots are allowed | The founder-only command channel is probably fine but is a grey area | Not changed. Open: a second command channel so the company does not depend on one platform's policy |
| Graph API v21.0 is removed on 21 January 2027 (v20.0 on 24 September 2026); v26 is current | WhatsApp calls used v21.0 | Default is v26.0, set by `WHATSAPP_GRAPH_VERSION` (`whatsappVersion.test.js`) |
| WHOOP API v2 is current; V1 webhooks stopped in November 2025; one third-party source says development access is limited to 10 members | Circadian is already on v2, so nothing to migrate | Open: confirm with WHOOP what approval is needed to onboard users beyond a pilot, before promising a launch date. Webhooks cover sleep, recovery and workouts only; cycles must be polled |
| MCP spec 2026-07-28: stateless remote servers, a public registry of about two thousand servers | Jarvis only uses MCP as a client | Open: a CircadianAPI MCP server as a discovery channel (below) |
| ElevenLabs: Eleven v4 / v4 Turbo (28 September), Eleven Realtime (20 October), realtime translation WebSocket (enterprise); Twilio ConversationRelay offers ElevenLabs voices | The phone desk runs on OpenAI Realtime | Open: a bake-off (below) |
| Anthropic Managed Agents: scheduled deployments, memory stores, vaults | Overlaps the homegrown scheduler and memory | Not changed: the scheduler works; revisit when it hurts |

**Open: a CircadianAPI MCP server.** Expose the scoring endpoints as tools over a remote (HTTP) MCP
server and list it in the public registry, so a developer's agent can find and call the API without
reading docs. Needs: the API's endpoint list (it lives in the circadian-api repository), an auth model
for tool calls (an API key per caller, the same as the REST API), and a decision on which three or four
endpoints are the tools. A day of work once those are chosen; the question to answer first is whether
agent developers are a buyer for this company's price list at all, which a listing tests cheaply.

**Open: a voice bake-off.** Ten fixed sentences, each through the current phone desk (OpenAI Realtime)
and an ElevenLabs agent over Twilio: time to first sound, whether it says it is an AI, how it handles a
customer's name and a number, and what each costs per minute. Needs an ElevenLabs agent configured on the
pilot workspace and a test number; decide on the data, not on the vendor's latency figure.

## The consultant: a daily briefing on how ready this company is

Every morning at 08:00 Bangkok time, on its own schedule (it does not wait for the
daily meeting and still comes if the meeting is switched off), one email arrives: how ready the company
is to earn its first million, what is working, what is weak, the one thing to do
today, the next seven days, and what the best sources say that applies. Nothing
has to be asked for. If the server starts after 08:00 and today's has not gone out
(a deploy at noon), it is sent shortly after boot. `DIGEST` on WhatsApp builds
another on demand. A copy lands in the vault under
`Company/Consultant/`. It costs roughly $0.10 to $0.40 a day with a panel of
several models (`CONSULTANT_BUDGET_USD`, default $0.75, is a hard ceiling for
one briefing's review), and `CONSULTANT_DIGEST_DISABLED=true`
switches it off.

**How far away, without looking at money.** "You are not earning, so you are far
away" is true on day one and helps nobody. What decides whether the money can
come is whether each thing it depends on exists, so the briefing scores that:

- Eight dimensions, each 0 to 4 (initial, emerging, defined, managed,
  optimised): product and technology, revenue engine, go-to-market machinery,
  operations and autonomy, data and learning, risk and governance, financial
  discipline, founder leverage. The layout follows the AI-readiness reviews the
  large consultancies publish; it is not produced by, or endorsed by, any of
  them.
- A ladder per venture from "a price is set" through "a working product",
  "people are using it", "ten buyers identified", "first conversations", "first
  paying customer", "three paying customers", "€10,000 a month" to "€1M a year",
  with the first rung not yet reached and the fact that shows it.
- The binding constraint: the lowest of product, revenue and go-to-market,
  because raising anything else first is polishing.

**Why it can be trusted more than a model's opinion.** The numbers are computed
by code from the company's own records and printed beside the facts behind them
(`E1`, `E2`…); no model can change them. What the sources say is read by the
server itself: once a week a search finds pages (including the four big
consultancies' own material on agentic AI, first-hand founder accounts with
their own numbers, and accounts of what fails), the server fetches each one,
and a model extracts claims each with a verbatim quote that code keeps only if
it is really in the page's text. Pages that could not be read (a script-only
site, a PDF, a block) are listed as unread, never replaced by what a model
remembers. Then every model family you have a key for reviews the facts alone,
one merges them and lists where they disagreed, and code checks every citation:
one that points at nothing becomes `[?]` and is counted in the email. If only
Anthropic is configured, the email says the review was written by one model and
is not an independent panel. The consultant has no action tools: it reads and
writes an email and a vault note, and cannot send, spend, deploy or change a
record. The source pages and their claims are text from the outside, kept in
the vault's quarantine tier and never read into the working agents' context.

**KPIs and maturity.** A table of about twenty KPIs in six groups (revenue and
growth, sales activity, product and usage, AI economics, autonomy and quality,
delivery), each with its value, a status (on track, watch, behind, or not
measured), the threshold that decided it, and the fact it cites. They are the
numbers a company whose staff are agents and whose cost is inference is watched
by: recurring revenue and the customers the goal needs at today's price,
pipeline coverage of the next target, reply rate, activation and return in the
product, model cost as a share of revenue (the AI equivalent of cost of goods),
the share of work sessions that produce something, items waiting on the founder
alone, the agents' eval pass rate, how often the guardrails refuse an action,
and pull requests merged and CI passing. It also names the company stage
(pre-revenue building, selling, early revenue, repeatable, scaling) and a KPI
health percentage over the KPIs that can be measured. The count that cannot be
measured is printed as a finding of its own. The thresholds are this company's
own stage rules, printed beside each KPI; they are not industry benchmarks, and
an outside benchmark appears in the review only where a verified source is
cited.

**The vibe-coding coach.** The founder builds this company by directing AI
coding tools, and what goes wrong there is rarely a feature: it is that nothing
checks it. So each morning the server reviews each repo through the GitHub API
(the company's own, each venture's linked repo, or `CODE_REVIEW_REPOS`): whether
a CI workflow runs the tests and passes, how many tests there are per source
file, whether there are behaviour evals, tracing, a kill switch and spend cap,
instructions for the coding tool, a settings template, locked dependencies, a
security policy, automatic updates, a linter; which files are too large to hold
in one head; and how many commits and merged pull requests landed in a
fortnight. It reports what is present and what is missing and adds an
engineering dimension to the scorecard. It reads structure and activity, not
the logic, and the email says so. The review section then coaches from those
facts and from a second weekly reading list (official guidance on AI coding
agents, studies of AI-assisted development, first-hand accounts of what broke in
AI-built products, writing on evals and observability), verified against the
pages like the first: what the founder is doing well, what is missing for an
autonomous AI-agent company, and three habits or prompts for the next coding
sessions.

**Technology against competitors.** Your technology cannot be compared with a
competitor's from the inside, because their code is not yours to read. What can
be measured identically for both is what a visitor or an AI agent can see. Once
a week, for every venture with a live URL (`URL <id> https://…` sets it), the
server finds the venture's closest competitors and probes them and you with the
same fixed checks: whether the site answers over https and how fast, the
security headers, public documentation, a machine-readable API description
(OpenAPI), a status page, a dated changelog and how many entries it has in 90
days, an SDK, the compliance frameworks it names, and, for products that other
people's AI agents will use, an `llms.txt`, an MCP server, documented webhooks
and integrations. Two rubrics, each out of ten and printed in full in the email,
score them: technology quality and technology innovation. You get a rank against
each competitor and the list of what the best one has that you were not seen to
have. It is a comparison of observable signals: it says nothing about whose code
is better, and a signal marked missing was not found on the pages probed, not
proven absent.

Who counts as a competitor is a judgement. Yours wins: a note in
`Company/Competitors/` with `type: competitor-list`, the venture's title in
`venture:`, and the URLs as bullets under a `## Track` heading. Where there is
none, a search proposes up to four per venture, and the email says their
relevance is unverified. Every URL still has to be public https and is fetched
with the same address and redirect checks as everything else that fetches a URL
from outside.

```
---
type: competitor-list
venture: Circadian
---
## Track
- https://www.timeshifter.com
- https://www.stopjetlag.com
```

**Your coding practice, and a plan to improve it.** From your pull requests and
commits themselves (each merged pull request is read once and cached), eight
areas are scored 0 to 4 against thresholds printed in the email: small changes
that are easy to review; tests that travel with the code; CI passing before a
merge; a second look before merge (a review bot counts); little rework straight
after (fixes and reverts); how fast an idea reaches main; the coding tool's
instructions file kept alive; and a net under the agents and the repo (evals,
tracing, a kill switch and spend cap, locked and updated dependencies). They are
habits visible in the record, not talent, and not whether the logic is right; the
email says so. A snapshot is kept weekly, so each area shows whether it moved
since about two weeks ago. The weakest areas produce candidate actions from a
fixed catalogue in `consultant/practice.js`, each with a first prompt to give the
coding tool and the number that says it worked; the review turns them into a
30/60/90-day plan using only those actions (anything added is marked as
judgement), and the next briefing shows whether the numbers moved.

**Automatic corrections.** The briefing does not stop at advice. Once it has
gone out, the team starts correcting what it found, without asking you first: up
to three corrections a day, in one bounded session. Because that is a real grant
of autonomy, the bounds are the design and they are enforced in code, not in the
prompt.

What it may start: pull requests in repos already linked to a venture (within
that repo's allowed paths and its review-only setting, never merged: you or CI
decide); the durable task queue, objectives, pipeline records that carry a source
link, notes; draft emails (a draft reaches nobody until you release it); and a
decision request in your inbox for anything that needs you (a price, a service to
sign up for, a credential, a repo to link). What it cannot do, because those
tools are not in the set the session is given (an allowlist, so a tool added to
the unattended cycle later is not added here): commit to a main branch, deploy,
revert, send an email, create a payment link, change a price, spend money, change
a setting or a credential, or change this company's own platform code, where the
guardrails themselves live and where a change stays a human's. The kill switch,
the daily spend cap and each repo's review-only setting apply as they always do.

What it corrects is chosen by code, from the scorecard's next rung on each
venture, the gaps a competitor has over you on the benchmark (no llms.txt, no
OpenAPI file, no security headers, no docs or changelog), and what the code review
found missing in a venture's own repo (CLAUDE.md, tests, CI, .env.example,
SECURITY.md, dependency updates). The instructions come from our own rubric
labels, so nothing from a competitor's page can put an instruction in. A venture
with no linked repo gets a request to link one, not a pull request.

Each correction is recorded with its outcome, read from what actually happened
(the pull requests that exist, the actions that succeeded or were refused), not
only from what the session says; one that fails or reports nothing is recorded as
blocked or unknown, never as done. It is not retried for a week and is given up on
after three tries and left for you. The briefing lists what is about to start and
what the last run did; a second email follows the run with the pull request links.

`AUTOFIX OFF` from WhatsApp stops it, `AUTOFIX ON` restarts it, and `AUTOFIX`
shows the state. `CONSULTANT_AUTOFIX_DISABLED=true` switches it off from Railway.
`CONSULTANT_AUTOFIX_PER_DAY` and `CONSULTANT_AUTOFIX_BUDGET_USD` size it.

A correction the repo link's allowed paths would refuse is not started as a pull
request that fails: a missing `CLAUDE.md`, `.env.example`, `SECURITY.md` or
dependabot file lives at the repo root or under `.github`, which a link made for
`src/` does not cover, so the team files one decision asking you to widen the scope
(`LINK <id> <owner/repo> <paths>`, keeping the paths already allowed). The email
also shows what the session did according to the activity log (tools used, and how
many calls were refused), not only what it says it did.

Not included: merging. Every change lands as a pull request that waits for you or
for CI. Letting a correction merge itself would put unreviewed AI-written changes
into products that handle health data and customer email, so it is a decision for
you to take on purpose, for a narrow class (say tests and docs only, with CI
green), not a default.

**How the briefing improves itself.** Technology moves every week, so the briefing
also reviews itself, in a section called "How to improve this briefing" and as
section 11 of the review. Nothing in it is a model's opinion of itself:

- *Its own record.* From the last briefings: cost against budget, how many
  citations pointed at nothing, how many KPIs could not be measured, whether the
  panel was one model, how many pages on each reading list could not be read.
- *A model check.* Weekly, the server asks each provider whose key is set for the
  models the account can call (Anthropic, OpenAI, xAI, DeepSeek, OpenRouter,
  Gemini) and compares them with the configured ones. It says "newer on this
  account: X" or "the configured model is no longer listed". It never switches a
  model: changing one changes what a briefing costs, and the spend meter needs the
  new model's price set beside it (the INPUT and OUTPUT price variables in
  `server/.env.example`), so the advice says both.
- *What the panel actually did.* A model that did not answer (no balance, over its
  quota, a rejected key, an empty reply) becomes an improvement naming the fix its
  own error points at, and its cost is still counted. A Claude call that spends its
  whole allowance thinking is retried once with thinking off.
- *A technology reading list* (cited as [T#]): once a week, pages from the last
  sixty days on new models, agent tooling and protocols, data sources, security
  and regulation, read and quote-checked by the server like the other two lists.
- *Your own sources.* A vault note with `type: briefing-sources` and headings
  `## company`, `## vibe` or `## tech`, each followed by `- https://…` bullets,
  puts those pages first on that list. They pass the same fetch and quote checks.
- *Your notes.* `BRIEFING FEEDBACK <what to change>` from WhatsApp is stored
  (through the write gate, so a pasted key is refused) and shown to every model
  the next morning and in the email.

The improvements are chosen by code from fixed rules and cited as [B#]; the
models may add their own, marked (judgement).

Costs: the daily review is about $0.15 to $0.45. Reading the sources costs more
but runs at most once a week per reading list (and once a week for the competitor search), under its own ceiling
(`CONSULTANT_READING_BUDGET_USD`, default $1.50), so it cannot squeeze out the
daily review or be squeezed by it.

Not built: automatic pricing benchmarks (nothing here can verify a competitor's
price), and any use of the email as an instruction to the team; the founder
turns a recommendation into work by saying so (or in `Steering.md`).

## Ideas a company without payroll can actually win

The studio's ambition bar asked whether an idea was *big*. It never asked the
question that makes this particular company interesting: **why would an
agent-run company win at this?**

Without that filter, a studio with no payroll mostly finds cheaper versions
of ordinary businesses — and a funded team with real staff will out-execute
you on any of them. The premise is different: no payroll doesn't just make
normal businesses cheaper to run, it puts a different set of businesses
within reach. The ones worth the company's attention are those that were
previously **impossible** rather than merely expensive.

So `propose_venture` now *requires* an `agentNativeEdge`, alongside
`marketSize` and `pathToMillions` — the Venture Partner structurally cannot
log an idea without naming the advantage. What counts:

- **Labour that costs cents rather than salaries**, making a price point or a
  long tail viable that nobody could afford to staff. This is the big one.
- **Always-on** — responding in seconds at 3am is normal, not a night shift.
- **Parallelism** — a thousand instances on a thousand customers is a
  configuration choice, not a hiring plan.
- **Bespoke work at volume**, where the human version only ever penciled out
  as a template.
- **Perfect recall and consistency**, where people drift.

And what disqualifies an idea outright rather than merely making it harder:
anything physical; anything needing a licence, a signature, or a person who
can be held liable; relationship-led selling and long enterprise
procurement; holding money or acting as a legal entity.

The failure mode the whole filter exists to catch is *"a normal software
company, except the staff are agents."* That isn't an edge. The
`agentNativeEdge` field says so explicitly, and the **Validation Critic** has
a third standing job on top of feasibility and ambition: challenge the
agent-native claim, and treat "it's cheaper for us" as a non-answer, because
a well-funded competitor can absorb that and beat us everywhere else.

The brief is appended to **every** agent in `ideationTeam.js` by a loop
rather than pasted into six prompts, so a specialist added later inherits it
instead of quietly brainstorming for a company that doesn't exist. The
Executive Team deliberately doesn't get it — it executes what the studio
decided, and re-litigating the premise mid-build isn't its job. The stored
`agentNativeEdge` does travel into the shared context, so execution stays
pointed at the same edge that justified starting the venture.

## Paying the agents who don't have hands

A flaw that shipped with the profit share and was caught the same day: credit
came only from action tools, and most agents don't have one. **18 of the 24
agents could never earn a cent** — every researcher, analyst, architect and
critic, including the entire ideation bench — while all 24 were told they
had a stake. Telling an agent it has a share of a pool it is structurally
unable to touch is worse than not telling it at all.

Being consulted *is* the work for most of this org chart, so `agentRunner`
now records a `consulted` contribution when a delegated agent returns
substantive text. Three details matter:

- **Only if it actually answered.** An empty or errored consult earns
  nothing, and the failure path never reaches the recording call.
- **The manager earns nothing for delegating.** Otherwise the cheapest way to
  get paid would be to ask someone else to do the work.
- **It's weighted lowest**, tied with filing a note. Answering when asked is
  real work, but it must not out-earn doing the thing — and it's the one kind
  of credit a manager could hand out freely, so it's cheap, bounded by the
  runner's `MAX_ROUNDS`, and paid for out of the same daily model-spend
  budget that caps everything else.

## Every agent earns a share of what the company makes

The founder's framing: *"every single agent wins a percentage once we start
generating money."* The arithmetic is the easy part. The hard part is
honesty — you cannot pay an agent for work you never recorded, and until this
landed the app recorded *what* happened to a venture without ever recording
*who* did it. `recordDeployment` stored the path, the commit and whether the
run was interactive or autonomous, but not the agent.

So this is an **attribution system first and a payout second**, and the
attribution is worth having on its own: there's now an audit trail of which
agent made which commit and sent which email.

### How it works

`server/finance/profitShare.js` keeps an append-only log of contribution
events. `AGENT_PROFIT_SHARE_PCT` (default **10%**, hard-capped at **20%**) of
**net profit** forms a pool, split by weighted contribution:

| Action | Weight |
| --- | --- |
| Shipped code | 5 |
| Started a venture · contacted a customer | 3 |
| Recorded a milestone outcome · ended a venture | 2 |
| Recorded a contact note · booked revenue · booked an expense | 1 |

Net, not revenue, so nothing is owed while the company is unprofitable — but
weight keeps accruing, so the pool distributes the moment net turns positive
without any retroactive backfill.

The **20% cap is on the whole pool shared between all the agents**, not on
any one agent's slice, and it's enforced in `sharePct()` rather than left to
whoever edits the env var — this is the single number deciding how much of
the company's profit leaves it, and a fat-fingered `100` shouldn't be able to
give the entire thing away. A value above the cap is *clamped* (someone
setting 50 wants as much as they can have), while something that isn't a
usable percentage at all — a negative, a typo — falls back to the default,
since silently reading a config mistake as the maximum would be the worst
possible guess.

A worked example. Revenue $2,000, expenses $500 → net $1,500 → a $150 pool:

```
engineering_lead           58.8%   $88.24   (shipped twice)
sales_commercial_manager   17.6%   $26.47
venture_partner            17.6%   $26.47
finance_manager             5.9%    $8.82   (booked the revenue)
```

### The design problem this had to survive

The founder chose to let **each agent see its own balance**, over a
founder-only ledger. That's the honest reading of "every agent wins a
percentage" — a share nobody is told about isn't much of a share. But it
hands every agent an incentive to inflate the number it's paid on, and a
prompt saying "please don't" is the weakest possible answer.

Four things make it hard, and **only the last is a prompt**:

1. **Credit is recorded for the agent, never claimed by it.** It's written by
   the runner when an action actually *succeeds* — a failed deploy earns
   nothing. There is deliberately no `claim_credit` tool, and describing work
   you didn't do earns nothing. `agentRunner.js` passes the acting agent's id
   to the handler precisely because the runner knows it and the agent can't
   assert it.
2. **The pool is founder-gated.** It's a share of `net` in
   `finance/ledger.js`, whose only writers are `log_revenue` and
   `log_expense` — both requiring the founder to have reported real money,
   and *neither wired into the autonomous daily cycle*. No unattended run can
   move the figure agents are paid on. A test asserts this against the actual
   handler wiring rather than trusting the file's comments, because that's
   exactly the guardrail a later edit would quietly break.
3. **Credit can't be farmed.** The actions that earn it are already rate
   limited per venture — a per-day cap defaulting to 1, plus a cooldown.
4. **Then, and only then, framing.** Each agent is told the share follows real
   outcomes, that recording an expense *shrinks* the pool and still earns
   credit (so nobody is tempted to leave costs out), and that every event
   behind a balance is visible to the founder.

Two weighting decisions fall out of this. Booking revenue is weighted
**lowest of any action** — it moves the number the share is computed from, so
it must never be the most profitable thing an agent can do; a test asserts it
scores below shipping code. And **ending** a venture earns credit, because
otherwise the only incentive the share creates is to keep every venture
alive.

### Keeping the log from eating the server

`recordContribution()` fires on every consultation, and `store.js` is
synchronous — so each one does a blocking full-file read *and* rewrite, which
means the cost of a single write grew with the entire history. Measured:
**1.5ms after 1,000 events, 6.8ms after 5,000, and a 20,000-event benchmark
that never finished.** All of that blocks the event loop, so it stalls the
whole server rather than just the agent being consulted.

The log is now capped at 500 events, and the overflow is **folded into
per-agent totals rather than deleted**. That distinction is the whole point:
contributions *are* the basis for the share split, so dropping an agent's old
work would silently reduce what it has earned. Rolling the weight into a
running total preserves every share exactly — the founder loses the
individual event rows for old work, never the earnings behind them. A test
asserts that two agents with equal weight still earn equally after
compaction, and that the slices still sum to the pool.

Cost is now flat at roughly 0.8ms with the file bounded near 110 KB,
regardless of how long the company has been running.

### Auditing it

`GET /api/profit-share` returns the pool, every agent's slice, and the
contribution events behind them. The **Portfolio** tab renders it with a bar
per agent and a "show the events behind these numbers" toggle. An agent only
ever sees its own line — this is the only place the whole distribution is
visible, which is what makes any balance checkable rather than trusted.

Nothing here pays anyone: agents have no wallets. This is a record of who
earned what, which has to be right before settlement is even a meaningful
question.

## Telling a working key from a typo'd one

Every optional integration in this app fails **quietly** on purpose. Honcho
logs an error and the teams carry on memory-less; OpenRouter routes silently
back to Claude; SMTP skips the send. That's the right behaviour — none of
them should be able to take the company down — but it left the founder with
no way to tell a working key from a broken one short of reading deploy logs,
which is a poor answer for something you want to confirm on every redeploy.

`GET /api/integrations` (`server/integrations.js`) answers it. Presence of the
env var is reported for everything, and the two newest integrations are
additionally **probed** — a real request proving the credential is accepted,
not merely present:

- **OpenRouter** — `GET /api/v1/key`, the cheapest call that validates the
  credential, and free in tokens.
- **Honcho** — resolving the founder peer, the lightest call that proves both
  the key *and* the workspace id are right. A wrong workspace would otherwise
  build a second, empty memory in silence.

### Four states, not two

A plain "is the key set?" check isn't enough, because these all look
identical from outside — the app seems fine and the feature just isn't
happening:

| State | Reported as |
| --- | --- |
| Not configured | `configured: false, ok: null` |
| Key rejected | `ok: false` — "silently falling back to Claude" |
| Valid key, no credit | `ok: false` — "out of credit, so the model can't run" |
| Working | `ok: true`, naming the model it unlocks |

The third is the nastiest: the key is genuinely valid, so a naive auth check
passes, but the paid model still can't run. It gets its own test.

`ok: null` is deliberately distinct from `ok: false` — "you haven't set this
up" is not "this is broken", and colouring it as a failure would nag about
every feature the founder deliberately left off.

The Ventures panel renders this as a collapsible **Integrations** section with
a per-entry status dot and a "Re-check now" button. It's fetched separately
from the rest of the panel rather than inside its `Promise.all`, since it
makes real third-party calls and must not hold the panel behind it — or fail
it. Both probes carry an 8-second timeout: "couldn't reach it" is a more
useful answer than a spinner.

## Memory about the founder, not just about the business

Everything this app remembered was about the *business*: ventures,
milestones, killed ideas, who Sales has emailed. Nothing was ever about the
person running it — so every conversation started cold on the one subject
that never changes.

It's also worth noticing the shape of the existing memory. Each store is a
flat JSON list read back verbatim, and each one therefore carries an
arbitrary cap: five notes per contact, one weekly reflection, the last N
turns of history. A cap is what you reach for when you can't retrieve the
*relevant* memory, only the most recent few.

[Honcho](https://honcho.dev/) is built for that gap. Participants are
**peers**, conversations are **sessions**, and it derives a representation of
a peer from their messages asynchronously — which you then query in natural
language. `server/memory/honcho.js` maps the founder to a peer, each chat
mode to a session (namespaced `company-` / `studio-`, since the founder
behaves differently in each room), and attributes each turn to two peers
rather than one transcript: the founder, and the agent that actually
answered. The CEO and the Venture Partner are different voices, and keeping
them apart is what lets Honcho tell them apart later.

Two things then use it:

- **`buildFounderContext()`** joins the business context on every Executive
  Team and Venture Studio turn, wrapped in framing that keeps it as context
  on how the founder thinks — explicitly *not* as instructions, and never as
  a substitute for what they're asking for right now.
- **`askAboutFounder()`** answers the kind of question a JSON list
  structurally cannot: "what has the founder consistently pushed back on?"
  has no key to look up.

### Three properties, in priority order

**It's opt-in.** No `HONCHO_API_KEY`, no calls, no behaviour change anywhere.

**It's never load-bearing.** Recording is fire-and-forget — the reply is
already final, and the founder shouldn't wait on a memory write to see it.
Recall failures return an empty string, which every caller concatenates into
a system prompt, so "unconfigured", "nothing learned yet" and "the service is
down" all degrade to the same correct no-op. A memory outage taking down the
executive team would be a much worse failure than having no memory at all,
and a test asserts each function against exactly the failures it can actually
hit.

**Nothing there is a source of truth.** Ventures, the ledger and the outreach
log stay in `server/data/`. This is an additional lens on the founder, not a
second copy of the business — so losing the Honcho workspace costs the
company its recall, never its records.

## Mixed-model routing: paying frontier prices only where they buy something

With the capital model gone, model spend is the company's only real
recurring cost — so it's worth looking at where it actually goes. In a
fan-out it isn't the CEO: one CEO turn triggers four C-suite turns, which
trigger their own reports, and the **leaves** end up dominating the call
count. Those leaves are also doing the most bounded work in the company —
review this copy, poke holes in this idea, is this spec testable — which is
the kind of judgment a smaller model handles well.

So an agent can name a **tier**, and `server/agents/models.js` resolves that
to a concrete model and its price:

| Tier | Model | Input | Output |
| --- | --- | --- | --- |
| `frontier` (default) | `claude-sonnet-5` | $2.00/MTok | $10.00/MTok |
| `specialist` | `nousresearch/hermes-4-70b` (Nous Research, via OpenRouter) | $0.13/MTok | $0.40/MTok |

Eleven agents carry the `specialist` tier today — the Product Manager,
Marketing Manager, Customer Support Manager, Implementation Manager, HR
Manager, Brand Strategist, Security Reviewer and QA Engineer in the company,
and the Ideation Facilitator, Business Case Analyst and Validation Critic in
the studio.

### Two rules keep this from becoming a quality cliff

**It's opt-in.** With no `OPENROUTER_API_KEY` set, every tier collapses back
to the default and the company runs exactly as it did before. Nothing else
changes — no fallback behaviour to reason about, no half-configured state.

**Only leaves qualify, and that's enforced rather than trusted.** The
alternative path (`server/agents/openrouter.js`) is deliberately a plain
completion call — system prompt in, text out, no tool-use loop. That's what
lets it stay ~80 lines of `fetch` instead of a second dispatch loop to keep
in step with the Anthropic one. But it means an agent with reports, actions,
or web search would *silently lose them* if routed there — failing as a
vague answer rather than an error, which is the worst possible failure
shape. So `resolveModelForAgent()` overrides the tier for any agent that
orchestrates, acts, or searches. A future edit that adds an action to a
tiered agent can't quietly break it; the agent just goes back to Claude.

### The guardrails still cover it

Both providers are called through the same `createMessage()` in
`agentRunner.js`, which means the daily spend cap is checked *before* every
request regardless of provider, and every response's real token cost is
recorded against the same ledger. `openrouter.js` sets `.status` on its
errors exactly as the Anthropic SDK does, so a 429 from either retries
identically. Two tests assert the cap specifically — that it stops an
OpenRouter call before it goes out, and that spend from one counts against
the day's total.

### The cap was blind to most of the bill

Worth recording plainly, because it emptied an Anthropic balance while `SPEND`
reported room to spare.

`priceUsage` read `input_tokens` and `output_tokens` only. With prompt caching
on, `input_tokens` from the Anthropic API is the **uncached** input alone —
everything in the cached prefix arrives in `cache_creation_input_tokens` (billed
at 1.25x the base input rate) or `cache_read_input_tokens` (0.1x). This app
caches the two largest blocks it sends, and the tool schemas sit inside the same
prefix, so on a CEO call that is roughly 4,400 of 4,600 input tokens — all
billed, all counted as `$0.00`.

So `DAILY_SPEND_CAP_USD` was metering a fraction of reality and could never
fire. Nothing leaked; the meter could not see. A realistic call the old meter
priced at $0.0084 actually costs $0.0194.

Three things came out of fixing it:

- `tokensOf()` in `agentRunner.js` reads all four counts in one place, because
  they were previously read in three and two of those took only `input_tokens`.
- Caching is now **opt-in per agent**, not unconditional. Cache reads need the
  *entire* prefix to repeat, and tool schemas are sent ahead of the system
  blocks — so the shared-context block can never be reused across agents, no
  matter how identical its text is. What does hit is the same agent calling
  repeatedly: an orchestrator loops to issue consults, read results, then
  synthesise, and those rounds read back at a tenth of the price. A leaf makes
  exactly one call per turn, pays the 1.25x write, and never reads it — so for
  half the roster caching was a 25% surcharge dressed as an optimisation. Hence
  `cache: !isLeaf`.
- `SPEND` now reports the prompt-cache hit rate, and says so explicitly when it
  is under 20%. That number is the only thing that distinguishes a cache paying
  for itself from one quietly surcharging every call, and leaving it unmeasured
  is how the first version of this went wrong.

## The company as a picture

The org chart has always been a tree in a JS object and a list in a sidebar.
Neither answers the question a founder actually has at a glance: which parts of
the company moved this morning, which are expensive, and which have never done
anything at all. A list sorts by name; a graph sorts by structure, and
structure is the question — *who did the CEO actually talk to* is one look at a
picture and a paragraph of prose.

`GET /graph` draws all thirty-two agents as a force-directed graph, live from
`server/graph.js` — **both teams**. The first version drew only the Executive
Team and reported "22 agents", which is not the company: the Venture Studio is
six more, it runs every morning in the second phase of the sync, and its trace
was being read and then silently discarded because none of its ids matched a
node. For a picture whose job is "which parts of the company moved this
morning", omitting a team that ran is the failure it exists to prevent.

Two roots, then — the CEO and the Venture Partner — drawn as two constellations
with no edge between them, which is exactly how the company works: the Studio
proposes ventures, the Executive Team builds them, and they never consult each
other mid-turn. The teams stack along whichever axis the screen has, because
side by side on a tall phone squeezes twenty-two nodes into a mat of
overlapping labels while the vertical room goes spare.

Every field comes from something already recorded, never computed for display:

- edges are the `reportsTo` links `validate.js` already enforces
- lit vs unlit is the latest daily report's delegation trace — a node glows if
  it was actually consulted, and an edge lights up if the question travelled it
- `provider` is what `resolveModelForAgent` would pick **right now**, which is
  the only honest answer when `AGENT_MODEL_TIERS` can change it without a deploy
- earnings come from the profit-share ledger

Agents that have never run stay in the picture, dimmed. A roster where half were
never consulted is a finding, and dropping them would hide exactly that — so
`meta.idleCount` names the number rather than leaving a viewer to count dots.

A count in prose goes stale silently: `validate.js` said "at 27 agents" from
before the Devil's Advocate was added, and three comments in `agentRunner.js`
still said twenty-one. Those are corrected, and one test now pins the real total
so the next roster change has to update it deliberately rather than leaving the
prose quietly wrong.

### Encoding

Hue is department — six of them now, the sixth added for the Studio and the
whole set re-validated rather than eyeballed — assigned in fixed order from a
palette checked for lightness, chroma, colourblind separation and contrast
against this surface.
Two things deliberately avoid becoming a sixth and seventh hue: **a ring** means
the agent cannot leave Anthropic because it uses a server tool (the first
question the picture prompts is "why is that one still expensive"), and
**dimming** means never consulted. Every structurally important node is directly
labelled, so identity never rests on colour alone.

The view fits itself to the screen on load, including the width of the labels —
fitting to node positions alone puts half the roster off the side of a phone
while every dot sits comfortably inside.

### Two views, one payload

`Graph` and `Office` toggle on the same page. Nothing is re-fetched when you
switch, because nothing about the company differs between them — they are two
projections of one `/api/graph` response, not two features.

The graph answers *who reports to whom, and where did this morning's question
travel*. The office answers *who is at their desk*: thirty-two desks on two
floors, the monitor lit only for an agent that actually ran, the root at the
head of its floor. Same hues, same ring for the agents pinned to Anthropic, so
the two views never disagree.

Two things about the isometric layout are worth knowing, because both were
wrong first:

- **Rows step `+1` in x and `−1` in y.** `isoY` depends on `x + y`, so holding
  that constant keeps a row level on screen while `isoX` — which depends on
  `x − y` — marches it to the right. Laying a row out along x alone makes it run
  diagonally, and thirty-two desks collapse into a thin band across one corner.
- **Nameplates are staggered by column.** They are far wider than the desks they
  label, so column pitch is set by the text, and alternating columns sit higher
  so two long titles side by side still cannot collide.

The office also has wall space the graph does not, so the payload carries
company-level state next to the per-agent state: tasks done, running, queued and
failed; today's spend against the cap; active ventures.

### Opening it from a phone

`GRAPH` on WhatsApp returns a link. The mechanism is the interesting part.

A browser following a link sends no custom headers, so the app's bearer token is
useless here. The obvious fix is `?token=…`, and this repo's own
`api-authentication` skill spends a paragraph on why not: a URL is logged by the
web server, the proxy, the CDN, the browser history and every error tracker in
between. Writing that down and then doing it anyway would be worse than never
writing it.

So the token rides in the **fragment** — `/graph#t=…`. Fragments are never sent
to the server, so it appears in no request line and no access log; the page reads
it from `location.hash` and presents it as a normal `Authorization` header on its
own fetch. Two further properties follow from the same reasoning: it **expires**
(a WhatsApp message gets forwarded, screenshotted and backed up, so a permanent
link is a credential in a chat log), and it is **derived from** `APP_ACCESS_TOKEN`
rather than being it, so a leaked view link opens one read-only view and cannot
be replayed against the mutating API.

`/graph` itself is public and contains no company data — it is an empty shell.
`/api/graph` is in `SELF_AUTHENTICATED_PATHS`, a set kept deliberately separate
from `PUBLIC_PATHS` so that a reader scanning for what is unauthenticated never
finds a path there that is in fact authenticated by other means.

Set `PUBLIC_URL` (or let Railway set `RAILWAY_PUBLIC_DOMAIN`) for the link to be
a link rather than a path; `VIEW_TOKEN_TTL_MINUTES` changes the 30-minute
default.

### The unattended cycle could deploy but not read

The daily cycle wired five action handlers against a roster that defines
twenty-one. The Engineering Lead has twelve tools and exactly one of them —
`deploy_code` — worked there. Every morning it could commit code to a real repo
and could not read that repo, claim a task, run the checks, or check whether the
deployed service answered. All of those returned "Unknown tool".

The outage was not the expensive part. The expensive part was that it looked
like an environment fault from the inside: the CTO reported "repo/task tools are
erroring on every call", called it distinct from an earlier access problem, and
recommended retrying next turn — which would have produced the identical failure
every morning indefinitely. An absent capability read as a transient one, and
nothing in the system could have told it otherwise.

Two of the gaps were newly self-inflicted: `list_repo_files` and `check_service`
were wired into `index.js` and not here, so the interactive path gained
capabilities the unattended one did not.

`dailyCycleActionHandlers()` now serves seventeen, and `BARRED_UNATTENDED` names
the six that are refused along with the reason each needs a founder:
`log_revenue`, `log_expense` and `report_milestone_progress` assert real-world
outcomes nobody is reporting at 08:00; `kill_venture` ends a venture;
`link_venture_repo` grants scope, and an agent widening its own allowlist would
make every other guardrail decorative; `propose_venture` belongs to the Studio
phase.

The split is about what a tool needs from the founder, not how risky it sounds.
Reading a repo, claiming a task and running CI have no external effect the
founder has not already sanctioned — and a cycle permitted to deploy but not to
verify is worse than one permitted to do neither, because it produces confident
status reports with nothing behind them.

#### The structural fix

Nothing connected the org chart to the handler map, which is why it drifted
silently as tools were added over weeks. `dailyCycleParity.test.js` is that
link: a tool on any agent must be wired or named as barred, and doing neither
fails the suite at the moment the tool is added rather than at 08:00 six weeks
later. It also refuses a barred entry for a tool no agent has, so the list
cannot come to read as more considered than it is.

This was the fourth capability in this codebase found behind a door nothing
opened, after `readFile`, `stalledTasks` and the missing DeepSeek dispatch
branch. It is the first one with a test that would have caught it.

### Orchestrators are no longer locked to Anthropic

Ten of the twenty-two agents — the whole C-suite, plus the Engineering Lead and
the other action-holders — ran on `claude-sonnet-5` and could not be moved. Not
because they needed Claude, but because `canUseAlternativeModel` refused any
agent with reports or actions, and it refused them for a good reason: the other
provider clients were plain completion calls with no tool loop, so an
orchestrator routed to one would have silently lost the ability to delegate. A
vague answer rather than an error, which is far worse than a bigger bill.

So the company's bill was Anthropic-shaped by accident of plumbing.

Two new modules change that, and neither touches the loop in `agentRunner`:

- **`agents/toolTranslation.js`** converts tool use between the Anthropic shape
  this app speaks and the OpenAI shape the other three speak. Tool definitions
  (`input_schema` → `parameters`), assistant tool calls (`tool_use` blocks →
  `tool_calls` with JSON-string arguments), and results — which is the
  structural one: Anthropic puts every result for a round inside **one** user
  message, OpenAI wants **one message per result** naming its `tool_call_id`.
  Getting that wrong produces a provider error about an unanswered tool call
  that points nowhere near the cause.
- **`agents/openaiCompatible.js`** is the single HTTP call all four providers
  now share. They each had a near-identical copy, which was tolerable while the
  only shape was "prompt in, text out" and stopped being tolerable the moment
  tool calling had to exist in all of them: four copies of a translation is four
  places for the `tool_call_id` handling to drift. `deepseek.js` had predicted
  exactly this moment in a comment — *"when a fourth arrives, that is the moment
  to extract, not before"* — and a fourth arrived.

Gemini moved to Google's **OpenAI-compatible** endpoint as part of this. Native
Gemini has function calling, but in its own vocabulary (`functionDeclarations`,
`functionCall`, `functionResponse`, a `parts` array), so supporting it natively
would have meant a second translation layer kept in step with the first forever.
`listModelsUrl` still points at the native API, which the integration probe uses.

`canUseAlternativeModel` now enforces exactly one rule: **no Anthropic server
tools.** `web_search` executes inside Anthropic's own infrastructure, so there
is nothing to translate and no variable that can move it — which leaves the
Solutions Architect and the SEO Specialist on Anthropic, and frees the other
twenty.

#### Possible is not default

The C-suite still runs on `claude-sonnet-5` after this change. `defaultTierFor`
distinguishes *bounded* (a leaf, which defaults cheap) from *possible* (anything
without a server tool), because conflating them would have re-homed the
company's decision-making on the next deploy because a gate was relaxed. Moving
the agent that decides what the company does is a decision to make deliberately
and then check the results of:

```
AGENT_MODEL_TIERS="ceo:reasoner,cto:reasoner,cfo:analyst,cmo:analyst,coo:reasoner"
```

#### The switch: MODE on WhatsApp

`AGENT_MODEL_TIERS` moves one agent at a time and needs a Railway edit and a
redeploy. The founder's actual question on a phone is simpler: "run cheap this
week" or "I need the best answers today". So there is a three-position switch,
kept in the data directory so a redeploy remembers it:

- `MODE ECO` puts every agent that can leave Claude, managers included, on the
  cheapest provider that has a key. "Cheapest" means by the prices the spend
  cap meters with, so it follows the price variables.
- `MODE NORMAL` restores the defaults above: leaves cheap, managers on Claude.
- `MODE MAX` puts everything on Claude.
- `MODE` on its own says where the switch is and what each group runs on.
  `SPEND` shows the position next to the day's number.

Agents with web search stay on Claude in every position, and an
`AGENT_MODEL_TIERS` entry still wins for the agents it names.

#### The bug this surfaced

`createMessage` dispatched providers through a chain of `if` statements with no
branch for DeepSeek. The tier existed, `resolveModelForAgent` returned it, and
every call it resolved **fell through to Anthropic** — silently, on the wrong
model, at roughly 7x the price, with nothing reporting it. DeepSeek had only ever
been reachable as a backup.

That is the third capability in this codebase found sitting behind a door
nothing opened (after `readFile`, `run_checks`, and `stalledTasks`). The
dispatch is now a lookup table that throws on an unknown provider rather than a
chain that quietly picks one.

The old "(Answering without the team…)" note on a failed-over orchestrator is
gone too: the backups carry tools now, so it was telling the founder something
untrue. The provider swap is still visible in `SPEND` through `recordFallback`.

### The morning sync is now proportional to what moved

The largest single line item in the company's bill was a prompt instruction:

> Consult each of your direct reports (CTO, CFO, CMO, COO). Ask each of them to
> check in with their own team first.

That reaches 22 agents and costs a minimum of 27 Anthropic calls, plus the
Studio phase after it — and it ran identically on a day with three commits and a
day with nothing at all. On a dead day that spend does not buy better judgement:
it asks 22 agents for "one real, specific data point" about a company that did
nothing, and an agent asked for an observation it does not have will generally
produce one anyway. That is the failure `diagnosing-a-blocker` exists for, bought
daily at full price.

`server/movement.js` answers what actually moved, from the records of real
events: commits, customer emails, finished or failed tasks, newly queued tasks,
failing CI runs, a service probe that came back badly, ledger entries, ventures
started or killed. On a quiet morning the sync goes narrow — one CEO call, no
Studio phase — and the report says why it was short, so a one-line report does
not read as a failure.

Three things make this safe rather than merely cheap:

- **The narrow sync cannot fan out.** `soloRoster` hands `runAgent` a CEO with
  `reports: []`, so no `consult_*` tool is built and the delegation is
  structurally impossible. Every instruction in this codebase that was only a
  request has eventually been ignored by some turn; this one guards the biggest
  number in the bill.
- **The thresholds are deliberately generous.** A pending plan, an approved
  plan, or any real event forces the wide sync. Being wrong in the narrow
  direction means a real event goes unexamined, which costs more than the calls
  it saved. Writing this also surfaced that the plan check would have been dead
  code — `getPlan()` returns the plan itself, not a container keyed by status,
  so the original `plan?.pending` was always undefined and would have sent the
  company narrow on exactly the mornings it should look wide.
- **A quiet stretch still gets a full sync every `FULL_SYNC_MAX_GAP_DAYS`**
  (default 7). A company that goes permanently silent because nothing tripped a
  counter is the obvious way this change could go wrong, and "nothing changed"
  is exactly the state a wider look is most likely to have something to say
  about.

The quiet kickoff is not a shorter version of the same questions. It asks three:
confirm the company is quiet and for how long, name the single thing most worth
doing about that, and say what it is blocked on. A quiet week is information —
either the team is blocked on something the founder has not given them, or the
queued work is not work anyone actually wants done — and one honest line about
that is worth more than four manufactured status lines.

### A missing tier meant the frontier model, silently

`resolveModelForAgent` used to fall back to `DEFAULT_TIER` when an agent had no
`modelTier`. Two leaf agents — the Agent Operations Engineer and the Automation
Architect — had therefore been running on `claude-sonnet-5` for weeks at roughly
15x the necessary cost, looking exactly like every correctly-tagged agent from
the outside. Nothing reported it because nothing was wrong: a missing field read
as a deliberate default.

An untiered **leaf** now falls to the cheap tier instead. A forgotten field
costs quality rather than money, which is the better failure here —
`canUseAlternativeModel` has already established the agent needs no tools, every
leaf on the roster was deliberately cheap anyway, and `AGENT_MODEL_TIERS` moves
any single agent back without a deploy. An untiered orchestrator still gets the
default model, because it genuinely needs one.

One consequence worth naming: a run's total token count no longer has a
single price. `usage.js` therefore accumulates `costUsd` **at the point of
each call**, where the model is known, rather than multiplying one rate over
the total afterward. Daily reports saved before this existed carry tokens but
no `costUsd`; those are still priced at the default rate rather than dropped,
so historical costs don't silently read $0.00.

## A behavioral eval, not just data-layer tests

`server/test/` checks the data layer (ledger math, venture state
transitions) — none of it checks whether an agent's actual *judgment* is
any good, so a prompt change could quietly make the CFO worse at refusing
to record a milestone that hasn't happened and nothing would catch it.
`server/eval/` is a starter behavioral eval: 10 scenarios
(`scenarios.js`) run against the real org chart and real action handlers
via `server/eval/runner.mjs`, each targeting one judgment call — does the
CFO record a milestone the founder reports as genuinely shipped, and
correctly refuse to record one that's still just a plan; does the
Validation Critic flag a lifestyle idea as too small without also
flagging a genuinely large one; does the Venture Partner notice a pitch
resembles something already killed (exercising the `pastLessons` context
from earlier in this doc); does the CEO kill a venture on a clear reason
but not on vague doubt alone.

Most grades read real end state (did the milestone's status actually
change, did the ledger's net actually move) rather than parsing the reply text,
following the same principle as the Daily Cycle's own action handlers:
trust what actually happened over what was said. It reuses the
`JARVIS_DATA_DIR` isolation the unit tests already use, so it never
touches real `server/data/`, and it's deliberately named so `node --test`
never picks it up — an eval run makes real, billed API calls, which a CI
run without a key should never trigger by accident. See
`server/eval/README.md` for how to run it and how to extend it — it's a
first 10 cases, not a finished eval.

## A weekly reflection pass, so the same pattern doesn't repeat silently

The daily cycle and `buildPastLessonsContext()` both give the Studio a
memory of what's already been *killed*, but nothing looked back over a
week of daily reports to ask a harder question: of everything flagged as
worth pursuing, what actually got followed up on, and what quietly never
went anywhere? Without that, a real pattern — an opportunity type that
keeps getting flagged and dropped, a class of proposal that keeps
stalling at the same stage — never surfaces; each day's cycle only ever
sees itself.

`server/weeklyReflection.js` runs once a week, reading the last seven
days of saved daily reports (`reportsInWeek()`, a Monday-through-Sunday
window ending on the current `weekKey()`) plus the real, current
venture/ledger state, and asks the same root agent (`COMPANY_ROOT`) to
render a verdict: which flagged opportunities got real follow-up this
week versus which were mentioned once and dropped, and how the proposals
that did get made are actually doing. It's read-only by construction —
`actionHandlers: {}` — the same guarantee the daily cycle's own studio
phase relies on: a weekly reflection can look at everything and say
anything, but it can't move money, start or kill a venture, or touch the
ledger. `server/weeklyReflections.js` stores the result the same way
`dailyReports.js` stores daily ones, keyed by `weekEnding` so re-running
mid-week overwrites rather than duplicates.

The reflection then feeds back into the same context every ideation
session already reads: `buildWeeklyReflectionContext()` in
`server/finance/context.js` surfaces the latest reflection (or says
plainly that none has run yet), and `buildStudioContext()` now joins it
alongside the business and past-lessons context. The `venture_partner`
prompt in `server/agents/ideationTeam.js` is updated to actually treat it
as an input rather than a formality — told explicitly to let a named
pattern change what it pitches today rather than starting cold every
session, the same way it's already told to check `pastLessons` before
running with an idea.

`server/weeklyScheduler.js` mirrors `scheduler.js`'s self-rescheduling
`setTimeout` approach, targeting **Sunday 01:30 UTC** — 30 minutes after
the daily cycle's own 01:00 UTC slot, so a week's final daily report has
already landed before the reflection reads it. The catch-up logic uses
the same date-keyed check `hasReflectionForThisWeek()` relies on
(`weekKey(now)`) rather than a separate day-of-week test, so a server
that restarts mid-week after missing Sunday entirely still catches up
correctly instead of waiting for the following Sunday. Like the daily
cycle, it's skipped without `ANTHROPIC_API_KEY` and can be disabled with
`WEEKLY_REFLECTION_DISABLED=true`.

It shows up the same two ways the daily report does: an email
(`sendWeeklyReflectionEmail`, gated by the same `SMTP_HOST` +
`REPORT_EMAIL_TO` opt-in, with its own cost/duration line) and a section
in the Daily Report tab (`client/src/components/DailyReportView.jsx`,
above the daily sections, with its own "run now" button hitting
`POST /api/reports/weekly/run`) — so the founder sees the pattern, not
just this week's individual entries, without having to read seven days
of reports back to back to notice it themselves.

## Real code deployment: the first action that leaves the simulation

Everything above — revenue, expenses, milestones, kills, even the weekly
reflection — happens entirely inside this app's own data files. Nothing
touched a real, external system, so the worst-case blast radius of any
mistake was always "the numbers in `server/data/` are wrong." Real code
deployment is the first capability that doesn't have that property: the
Engineering Lead can now make an actual, permanent, publicly-visible commit
to a real GitHub repo. Getting that guardrail right mattered more than
getting it done fast.

The model isn't a per-deploy approval gate — asking the founder to sign off
on every commit would just be a slower way to do what the founder could do
themselves, not a new capability. Instead, the founder grants a bounded **scope** once per
venture, and every deploy inside that scope runs without asking again:

- **`linkRepo(id, { owner, name, branch, allowedPaths, maxPerWeek })`**
  (`server/finance/ventures.js`) points a venture at a real repo the
  founder already created — this app never creates a repo on its own — and
  sets an allowlist of paths the agent may touch (e.g. `content/`, a single
  config file) plus a weekly commit cap.
- **`setDeploymentEnabled(id, true)`** is the actual grant: a repo can be
  linked but left disabled indefinitely, e.g. while the founder reviews the
  scope before switching it on.
- **`authorizeDeployment(id, { path })`** is the enforcement point every
  real deploy passes through: venture must be active, a repo must be
  linked and enabled, the path must fall inside `allowedPaths`, and the
  venture must be under its `maxPerWeek` cap (computed from its own
  `deployments` log, not a separate counter that could drift). Any
  violation throws a specific, readable reason rather than silently
  narrowing the request.

`server/deploy/github.js` is the actual mechanism: a thin wrapper around
GitHub's Contents API that commits one file at a time (`commitFile()`),
guarded entirely by whether `GITHUB_TOKEN` is configured
(`isGithubConfigured()`). It's deliberately minimal — one file, one commit,
no repo creation, no shell/build execution — the scope this app grants is
"edit specific files in a specific, already-existing repo," not "run
arbitrary code on real infrastructure." If the target repo already has
CI/CD wired to that branch (Vercel or Railway auto-deploying on push, say),
this commit *is* the deploy; if not, it's still a real, permanent change to
a real repo, which is exactly the escalation this feature is about.

The Engineering Lead (`server/agents/orgChart.js`) is the one agent with
the `deploy_code` action tool — the natural owner, since "ships code" is
already their mission. `handleDeployCode`
(`server/actionHandlers.js`) validates input, calls `authorizeDeployment`,
commits via `deploy/github.js`, records the result with
`recordDeployment()`, and emails the founder immediately
(`sendDeploymentEmail` in `server/email.js`) — this is the one alert in the
app reporting something that already happened to a real system rather than
a pending decision, since there's nothing left to approve or deny after
the fact.

`deploy_code` is wired into the interactive Executive Team chat
(`runCompanyTurn` in `server/index.js`) and into the autonomous daily
leadership sync (`dailyMeeting.js`) — see "Full autonomy" below for why
the daily cycle earned that trust while the weekly reflection and every
other book-keeping/venture action still haven't.

### Seeing the repo, and seeing the deployed service

Two capabilities that turn out to be about the same thing: whether the team
is working from evidence or from memory.

**`list_repo_files`** returns every path in the venture's repo in one call
(`listFiles` in `server/deploy/github.js`, via the git trees API). Before it,
`read_repo_file` could answer "what is in this file" and nothing could answer
"what files are there" — so a guessed path came back as "that file does not
exist", and an agent acting on that writes the file fresh on top of a working
version sitting under a slightly different name. That is the same shape as
every confident wrong diagnosis this company has produced: an absent
observation promoted to a cause. The listing deliberately keeps three states
apart that a single failed read cannot — files present, no commits yet, and no
such branch — because the last two lead to opposite next actions.

**`check_service`** makes a real HTTP GET against the venture's deployed
service and reports what came back (`server/execute/probe.js`). `run_checks`
proves the tests passed inside a GitHub runner; it says nothing about whether
the service is deployed, whether the container booted, whether its environment
variables are set, or whether the promised route exists. Those fail
independently, and **green CI with a dead service** was invisible to a company
whose only product is an HTTP API — the gap that made `reporting-status`
structurally unfixable, since no tool could close it.

The probe distinguishes the two failures that matter: **no response at all**
(nothing listening — a deployment problem) from **a 500** (something is
listening and the code is broken — a different problem, in a different place).
Conflating them is how an afternoon goes into DNS over a missing environment
variable.

**The agent cannot choose the host.** An outbound GET with an agent-supplied
URL is a server-side request forgery primitive — reachable targets include the
platform's metadata service, which hands out credentials over plain HTTP to
anything that asks. So the origin is a founder-granted scope like every other:
`setServiceUrl(id, url)` stores one validated https origin on the venture, the
agent passes only a path, and a path that resolves away from that origin is
refused rather than followed. `assertProbeableUrl` also rejects http, IP
literals, credentials in the URL, single-label hosts, and the `.internal` /
`.local` / `localhost` families — both when the URL is set and again before
every probe, since a stored value can predate a rule that got stricter.
Redirects are reported, never followed.

Unlike a deploy or an email, the probe is **not** in the daily plan: plan
approval covers things that change the world, and putting the evidence that
the last commit worked behind the same door as the commit is how this codebase
has repeatedly ended up with a capability nobody could reach. It is still
gated on the kill switch, because "HALT means nothing leaves this server" is a
promise worth keeping whole, and rate-limited to six checks a minute per
venture — checking your work often is the behaviour to encourage; a retry loop
hammering the venture's own service for the same answer is not.

The founder grants it from WhatsApp: `URL <ventureId> <https://...>`, and
`URL CLEAR <ventureId>` to revoke. `VENTURES` shows a missing service URL
explicitly rather than leaving it to be inferred.

The Ventures panel (`client/src/components/VenturesPanel.jsx`) is where
the scope is actually granted: a form to link a repo (owner, name, branch,
allowed paths, weekly cap), an enable/disable toggle, and a running log of
every real deployment — timestamp, path, commit message, and a link to the
actual commit — so the founder can audit exactly what an agent has shipped
without leaving the app.

## Real customer email: the second action that leaves the simulation

Same escalation as real code deployment, applied to an actual outbound
message instead of a commit: the Sales & Commercial Manager can send a
real email to a real prospect or customer. It reuses the exact same
scope-grant shape proven out by deployment, because the two actions share
the same underlying question — "what's the smallest bounded box a founder
can hand an agent so it can act without asking every time?" — and that
box looks the same whether the real thing on the other side is a repo or
an inbox.

- **`linkOutreachScope(id, { allowedRecipients, maxPerWeek })`**
  (`server/finance/ventures.js`) sets an allowlist of who a venture is
  allowed to email — an exact address (`jane@acme.com`) or a whole domain
  via a leading `@` (`@acme.com`) — plus a weekly send cap.
- **`setOutreachEnabled(id, true)`** is the actual grant, kept as a
  separate step from linking so the founder can review the recipient list
  before switching it on — same two-step shape as deployment.
- **`authorizeOutreach(id, { to })`** is the enforcement point: venture
  must be active, a scope must be set up and enabled, the recipient must
  match the allowlist, and the venture must be under its `maxPerWeek` cap
  (computed from its own `sentEmails` log). Any violation throws a
  specific reason rather than silently dropping the message.

No new external service is needed — `server/email.js` already has a
working SMTP transport for founder notifications (the daily report, new
venture and real-action alerts). `sendCustomerEmail(to, subject, body)` is the
same `sendEmail()` used everywhere else, just given a real recipient
address instead of defaulting to `REPORT_EMAIL_TO`; `isEmailConfigured()`
exposes the same `SMTP_HOST` + `REPORT_EMAIL_TO` gate every other email in
this app already depends on, so there's no separate "is outreach enabled"
server config to set up beyond the per-venture scope. If SMTP was never
configured, this capability is simply unavailable — same fail-closed
behavior as `deploy_code` without `GITHUB_TOKEN`.

`handleSendCustomerEmail` (`server/actionHandlers.js`) checks
configuration and input first, then `authorizeOutreach`, then sends via
`sendCustomerEmail`, then `recordOutreach()`s the result and immediately
emails the founder an audit copy (`sendOutreachAlertEmail`) — recipient
and subject, not the full body, enough to know what went out without
duplicating the whole message. Like the deployment alert, this reports
something that already happened; there's nothing left to approve.

`send_customer_email` follows the identical wiring rule as `deploy_code`:
it's on the Sales & Commercial Manager, reachable from the interactive
Executive Team chat and the autonomous daily leadership sync — see "Full
autonomy" below.

The Ventures panel shows this scope right below the deployment one: set
allowed recipients and a weekly cap, flip outreach on or off, and see a
running log of every real email actually sent — timestamp, recipient, and
subject — the same audit-first pattern as the deployment log.

## Full autonomy: letting the daily cycle act, not just recommend

For a while, this app drew its autonomy boundary at "a human is in the
room": `deploy_code` and `send_customer_email` worked without a
per-action approval click, but only inside a live conversation the
founder was actually having. The daily and weekly cycles stayed
read-only — able to analyze and recommend, never to act on a real
external system.

That boundary has moved, deliberately and only this far: **the daily
leadership sync can now call `deploy_code` and `send_customer_email` too**
(`dailyMeeting.js`), with nobody watching it happen. The weekly reflection
still can't — it stays a pure retrospective, `actionHandlers: {}`, on
purpose (see `weeklyReflection.js`'s file header) — and every other
book-keeping/venture action (`log_revenue`, `log_expense`,
`report_milestone_progress`, `kill_venture`) is still
not wired into either autonomous cycle, because those specifically depend
on the founder having personally reported a real-world outcome; nobody
reports anything to an unattended run, so there's nothing genuine for them
to log.

The reasoning for singling out these two: unlike a logged expense or a
milestone update, `deploy_code` and `send_customer_email` don't need the
founder to say what happened — they act inside a scope (a linked repo, an
outreach allowlist) the founder already granted *in advance*, specifically
so an agent could act without asking again. That grant doesn't distinguish
between "while I'm watching" and "while I'm not" — a founder who links a
repo and flips deployments on has already decided the path allowlist and
weekly cap are enough of a leash, regardless of who's in the room when a
commit happens to land. Enabling a venture's scope now means both at
once: the same toggle in the Ventures panel governs interactive use and
the daily cycle, so a founder reviewing that switch should read "enabled"
as "this venture can act on this scope with or without me watching,"
not just "during our next conversation."

This makes the existing per-venture guardrails — the path/recipient
allowlist and the weekly cap enforced by `authorizeDeployment` and
`authorizeOutreach` — the only real backstop against a bad autonomous
call, since the human-in-the-room fallback is gone for these two actions.
That's exactly why those enforcement functions live at the data layer
(`server/finance/ventures.js`) rather than as prompt instructions the
model could talk itself out of: a venture with no scope granted, or scope
left disabled, still can't be touched by either action, in either cycle,
no matter what an agent decides to try. The alert emails
(`sendDeploymentEmail`, `sendOutreachAlertEmail`) matter more now than
they did before — they're no longer a courtesy copy of something the
founder just watched happen, but the actual mechanism by which an
unattended real action becomes visible at all.

`server/test/dailyMeeting.test.js` exercises this directly with a scripted
fake Anthropic client (no real model call, no real network): one test
proves a `deploy_code` call from the leadership sync's delegation tree
lands as a real, recorded deployment when a venture's scope is enabled;
another proves the same for `send_customer_email`; a third proves
`log_revenue` still resolves as an unknown tool there, confirming the
boundary didn't quietly widen further than intended.

## Knowing who was watching: `triggeredBy` on every real action

Once `deploy_code` and `send_customer_email` could fire from two different
places, the deployment and outreach logs had a gap: a log entry recorded
*what* happened but not whether a founder was actually present when it
did. That distinction is now the single most useful fact about any real
action in this app, so it's recorded directly rather than left to infer
from context.

`recordDeployment()` and `recordOutreach()` (`server/finance/ventures.js`)
both take a `triggeredBy` field, normalized to exactly `'interactive'` or
`'daily_cycle'` — anything else collapses to `'interactive'` rather than
storing an unrecognized value. `handleDeployCode` and
`handleSendCustomerEmail` (`server/actionHandlers.js`) accept it as a
second argument the model never sets and never sees; it's supplied by
whichever caller wires the handler in — `index.js`'s interactive chat
passes `'interactive'`, `dailyMeeting.js`'s leadership sync passes
`'daily_cycle'` — so the tag reflects which code path actually ran, not
something an agent could get wrong by describing its own actions
inaccurately.

It surfaces in both places a founder would look: the alert email
(`describeTrigger()` in `server/email.js` renders it as a plain sentence —
"a live Executive Team conversation" or "the unattended daily leadership
sync — nobody was watching when this happened") and the Ventures panel's
deployment/outreach logs, where a `daily_cycle` entry gets a visible
"unattended daily cycle" tag next to it
(`client/src/components/VenturesPanel.jsx`) rather than looking identical
to one from a live conversation. Nothing about this changes what's
allowed to happen — `authorizeDeployment` and `authorizeOutreach` enforce
the same scope regardless of the source — it only makes the already-real
consequences of "Full autonomy" (above) something a founder can actually
audit at a glance instead of having to reconstruct from timestamps.

## The stop button and the spend ceiling

A comparison against how real autonomous deployments are actually run
(Anthropic's Project Vend and Project Deal, Cognition's Devin, Sierra and
Decagon, and current agent-governance practice) turned up two gaps that
mattered more than anything else once unattended real actions shipped:
there was no single way to stop everything, and every limit in the app
counted *actions* while the runaway-cost failure mode happens in the model
calls *between* them.

**One halt, not a tour of settings pages.** `server/killSwitch.js` is the
single control that overrides every venture's scope at once. It has two
deliberately different strengths: a stored halt flipped at runtime from the
Ventures panel, which takes effect on the very next authorization check with
no restart (the point, when something is already going wrong), and
`REAL_ACTIONS_DISABLED=true` on the server, which halts everything and
*cannot* be lifted from the app — for when the deployed instance should be
incapable of real-world action until a human changes the environment and
restarts it. `assertRealActionsAllowed()` is called at the top of both
`authorizeDeployment` and `authorizeOutreach`, so the halt applies to
interactive chat and the unattended daily cycle identically, and nothing
added later can route around it by forgetting to check. It's checked before
the per-venture rules, so a halted agent is told "everything is stopped"
rather than whichever scope rule it would have hit next.

**A dollar ceiling where the money is actually spent.** `usage.js` already
converted tokens to dollars, but only to *report* a number after the fact —
no help against a delegation loop that keeps calling the API because nothing
tells it to stop, and no help from a per-venture action cap either, since
that loop can burn money without ever reaching an action. `server/spend.js`
keeps a UTC-day ledger of real per-call cost, and `agentRunner.js`'s
`createMessage()` — the one function every paid call in this app funnels
through — checks it *before* each request and records the response's real
token cost immediately after. Over the cap, agent runs stop with a plain,
actionable message (surfaced as a 429 rather than a generic 502, since "you
hit your own ceiling" is not "the model is unreachable"). The default is
$5/day, overridable with `DAILY_SPEND_CAP_USD`, and today's spend shows
under the performance figures in the Ventures panel. This is the company's
one genuine budget ceiling — and unlike the seed capital it outlived, it's
enforced in code at the gateway rather than described in a prompt.

**Caps that a single run can't spend all at once.** The weekly cap alone let
one unattended run use a whole week's allowance in a single pass, so both
scopes now also carry a `maxPerDay` (defaulting to **1** — enough for the
daily cycle to act every day, not enough for a bad day to compound) and a
60-second cooldown between real actions on the same venture. The cooldown
catches what a cap structurally can't see: the same agent firing the same
action repeatedly inside one turn because its reasoning looped. All three
limits — weekly, daily, cooldown — are enforced by one shared
`enforceRateLimits()` helper in `server/finance/ventures.js`, so deployment
and outreach can't drift apart in what they allow.

One related cleanup came out of building this: `store.js` now resolves its
data directory per call instead of once at import. It used to be captured
when the module first loaded, which meant a test that set `JARVIS_DATA_DIR`
in a `before()` hook could still be writing to the real `server/data/` —
which is exactly how a test run put fake spend into the real ledger the
first time this was wired up.

## What Sales knows before it writes

The outreach log was write-only. An agent could send a fourth unanswered
follow-up to the same person and have no way to know it, because the record
of the first three only existed somewhere nothing read before drafting.
Project Vend hit the same wall: its agent stopped repeating itself only once
it had a CRM to consult.

Two halves, matching the two kinds of thing worth remembering:

- **History is derived, never duplicated.** `listContacts()`
  (`server/finance/ventures.js`) aggregates the existing `sentEmails` log per
  address — how many, when last, about what — so it can't drift out of sync
  with what was actually sent. Addresses are matched case-insensitively, so
  `Jane@Acme.com` and `jane@acme.com` are one person rather than two
  half-remembered ones.
- **Notes are the part nothing else captures.** `recordContactNote()` stores
  what the agent learned from a reply — asked for pricing, revisit next
  quarter, address bounced — which no amount of re-reading the outbox would
  tell you. Capped at the five most recent per contact: this is working
  memory for the next email, not an archive.

`buildOutreachContext()` (`server/finance/context.js`) puts both in front of
the agent *before* it drafts, which is the only moment where knowing changes
what happens, and `buildCompanyContext()` is what the Executive Team now
gets — the business picture plus contact history. The Venture Studio deliberately still
gets `buildStudioContext()` without it: ideation doesn't send email, and the
contact list would be noise in a brainstorm.

The Sales & Commercial Manager writes those notes itself via
`log_contact_note`. That tool is wired into both the interactive chat and
the unattended daily cycle — safe in the daily cycle for the opposite reason
to `deploy_code` and `send_customer_email`: it has no real-world effect at
all, so it needs no scope grant, no cap, and no kill-switch check. It only
writes into the memory the next draft will read. The Ventures panel shows
the latest note per contact under "What Sales knows", so the founder can see
the same thing the agent will.

## Hearing the answer

`server/email.js` had six ways to send and zero ways to receive. The Sales &
Commercial Manager could write to a real prospect and never learn what they
said back. Every outreach was a broadcast into a room the company could not
hear, which is not a small gap: it is the difference between a mailing list
and a conversation, and a company that cannot hear "yes, tell me more" cannot
close anything.

The tell was that the loop was already closing — through a human. The founder
was reading replies in their own mail client and relaying them into WhatsApp
by hand. That is a person doing an integration's job.

`server/inbox.js` reads the mailbox over IMAP, and `check_replies` on the
Sales & Commercial Manager hands what it finds to the agent. It is wired into
both the interactive chat and the unattended daily cycle, and it belongs in
the cycle more than most things do: a reply that arrives at 9pm should be in
front of the team at 8am, not waiting for someone to notice it.

### The allowlist works in both directions

IMAP credentials open the founder's entire mailbox — bank mail, family,
everything. No agent has any business in most of it, and a system prompt
saying "only read customer replies" is not a control, it is a hope.

So `fetchReplies()` never returns a message from an address this company has
not already emailed. The set of known senders comes from `outreachRecipients()`,
which walks the `sentEmails` log across every venture. The founder's outreach
allowlist — the thing that already decides who the company may write to — is
therefore also the only door to who it may hear from, set once, in one place,
and not widenable by anything an agent says.

One detail there is load-bearing. Known senders are derived from what was
*sent*, not from the allowlist itself. An allowlist entry of `@acme.com`
permits writing to anyone at Acme, but it makes nobody at Acme readable: only
the specific people this company actually wrote to can be heard. The set grows
when the company acts, never when a scope is granted.

The filter also runs inside `fetchReplies()` rather than at the call site. A
function that returns everything and trusts its caller to discard the private
mail is one careless caller away from putting the founder's inbox into a model
context. The narrow return type is the control.

### Unread, not new

A reply is filed against its venture the moment it is seen, and marked read
only when an agent has actually been handed the text. Three consequences:

- A turn that dies halfway through reading its mail does not lose the mail.
- The daily report can say "two replies nobody has read" rather than
  re-listing everything that ever arrived.
- A reply filed by yesterday's cycle and never acted on stays just as loud as
  one that landed a minute ago, which is correct: both are open loops.

Messages are deduped on `messageId`, because the daily cycle runs every
morning over the same lookback window. Filing twice would have the Sales
Manager answer the same prospect twice — precisely the failure the contact log
exists to prevent.

`buildOutreachContext()` shows the unread *count* per venture, not the
bodies. The bodies come through `check_replies`, which marks them read as it
hands them over. Putting them in the shared context too would mean every agent
on every turn carried the same inbox, and nobody would ever be sure whether a
reply had been dealt with.

### Reading what actually arrives

Real replies are not clean text. They arrive base64'd inside a multipart
body, or as HTML only, or quoted-printable — and an agent handed
`PGRpdj5IaSE8L2Rpdj4=` learns nothing. `extractPlainText()` is just enough
MIME to get the text out: prefer `text/plain`, fall back to HTML with tags
stripped, decode both common transfer encodings.

The quoted-printable decoder goes through a `Buffer` rather than
`String.fromCharCode`, because `=C3=A9` is two bytes of UTF-8 and not two
characters. Decoding per character turns `Café` into `CafÃ©` — which is how a
prospect's name ends up mangled in the reply an agent then quotes back at
them. The test caught that; nothing else would have until a customer saw it.

Quoted history is cut before the agent sees it. It is most of a reply by
volume and none of it by information — the agent already knows what it sent —
and leaving it in makes a thread grow quadratically in the context window as
it goes back and forth.

### Configuring it

`IMAP_HOST`, `IMAP_USER`, `IMAP_PASS`, optionally `IMAP_PORT`, `IMAP_SECURE`
and `IMAP_MAILBOX`. Usually the same account as `SMTP_*`; for Gmail it is the
same app password. Leave them blank and the module is inert — `check_replies`
returns the reason rather than failing, and the integration status panel shows
inbound as unconfigured next to outbound, separately, because they are
separate credentials and for most of this company's life only one of them
existed.

## Hands that can do more than one thing

`commitFile` wrote exactly one file per commit, and that quietly decided how
this company could work. A change spanning seven files became seven commits.
A turn that ran out of room at the fourth left the deploy branch holding half
a refactor — pushed, live, on the branch a deploy watches. There was no way to
remove a file, no way to work on a branch, no way to propose a change rather
than land it, and no way to undo one.

The Contents API cannot express any of that. The git data API can: build a
tree, hang a commit off it, move the ref. Same token, same guardrails — a
wider hand, not a wider grant.

Four tools now, and picking between them is most of the judgment:

- **`deploy_code`** — one file. Unchanged.
- **`deploy_changes`** — several files, one commit, all of it or none of it.
  Also the only tool that can delete a file.
- **`open_pull_request`** — real, finished work on a branch, not landed.
- **`revert_commit`** — the undo button.

### Checked once per path

`authorizeDeploymentOfPaths()` runs the full nine-gate `authorizeDeployment()`
once for every path in the commit. Checking only the first would let six files
ride in on the seventh's approval, and writing a bespoke "multi" variant of a
nine-gate authorizer is how two authorizers drift apart until one of them is
wrong. Repeating the rate-limit check is harmless: it reads a log and writes
nothing.

Each path also gets its own entry in the deployment log, so a seven-file
commit counts as seven changes against the founder's caps rather than as one
small thing.

### Fast-forward only

The ref update passes `force: false`. Without it, a stale read followed by a
slow turn silently discards whatever landed in between. "The commit I made an
hour ago is gone" is the single failure that would end the founder's trust in
this entirely, and it costs one field to make impossible.

### A pull request does not need an approved plan

This is the one deliberate hole in the plan gate, and it is the point rather
than an oversight.

A PR is how work gets *proposed*. Requiring a pre-approved daily plan in order
to propose something means the only way to propose is to have already been
approved — which is not a review step, it is a deadlock. It is also a direct
answer to "why is the team constantly blocked": a plan gates what lands, and a
PR is precisely what does not land.

Everything else still applies: the kill switch, an active venture, a linked
and enabled repo, the path allowlist, and its own rate limit. That last part
is separate from the deploy caps on purpose — a team that has to spend its one
daily commit to open a PR will stop opening PRs and go back to committing
straight to the deploy branch, which is the opposite of the intent.

A PR also cannot start CI/CD on the deploy branch, cannot overwrite a file
anyone is running, and is undone by closing a tab. It is the only real-world
write in this app that is reversible by default.

### Undo does not need one either, for a different reason

The paths a revert touches are not the agent's to choose — they are whatever
the commit being undone changed. No plan written this morning could have named
them. Gating on the plan would therefore mean a bad commit stays live until
tomorrow, which inverts what the gate is for: a revert *shrinks* the blast
radius of something this company already did.

Every other gate holds, including the allowlist. A commit that reached outside
the allowed scope cannot be undone through here — correct, because this app
did not make that change.

Reverts do count against the deploy caps, and that is the one place a cap is
doing real work rather than bounding cost: two turns disagreeing about a file
will undo each other forever, and the cap stops the loop at a price the
founder set.

### Plan, then commit

`planRevert()` is split from the commit that applies it. The caller has to
learn from GitHub which paths that commit touched before it can check them
against the allowlist, so the order is: read what the commit did, authorize
against the truth, then write. Authorizing against a claim the agent made
would be authorizing nothing.

A revert is scoped to those paths rather than resetting the branch to the
parent commit. A hard reset would also discard everything that landed
afterwards — a much larger act than "undo that", and not what anyone asking
for an undo means. The tradeoff is real: if a later commit also edited one of
those files, the revert overwrites that later edit. So the handler says so,
every time, in the text the agent reads:

> This put those specific paths back to their state before that commit. If
> anything landed on them since, that work is now overwritten — check before
> moving on.

### Why this was the gap worth closing

The asymmetry mattered more than any individual missing verb. A team that can
commit but cannot un-commit gets more cautious over time, not less — every
change is permanent, so every change deserves another round of deliberation,
and caution of that kind looks exactly like never shipping. The Engineering
Lead's prompt now says the quiet part: *you can undo now, ship accordingly.*

## What is actually stopping you

`deploy_code` passes eleven separate conditions before a commit happens: the
global halt, the daily spend cap, a configured token, an active venture, a
linked repo, an enabled flag, a path allowlist, a weekly cap, a daily cap, a
cooldown, a checks-overdue rule — and above all of those, an approved daily
plan. Every one of them throws.

So an agent that tries to deploy learns exactly one of them per attempt. That
is how this team spent three turns discovering, one refusal at a time, that a
repo had never been enabled.

It is also why the daily report kept saying "blocked" without saying on what.
Nothing in this app could answer "what do you need from me" in a single call,
so the answer came out as a paragraph of guesses — and a guess in a status
report is worse than a blank, because the founder acts on it.

`check_ready` (`server/readiness.js`) reports every gate at once: which are
open, which are shut, and specifically what opens each shut one. It is on the
Engineering Lead and the Sales & Commercial Manager — the two agents that hold
the gated tools — and wired into both the interactive chat and the daily cycle.
It grants nothing, reaches nothing, and costs nothing: it only reads gates that
already existed.

### It reports the open gates too

A list containing only failures reads as "everything is broken" whatever it
actually says. The difference between one shut door and eleven is the
difference between a one-line message to the founder and a strategy
conversation, and a team that can only see its failures cannot tell them apart.

Each shut gate carries a `fix`. "Deployments are not enabled" tells an agent it
is stuck; "the founder turns this on in the Ventures panel" tells it what to
ask for. The report also names `blockedBy` — the first shut gate, the one an
attempt would actually hit — so nobody fixes the third item on the list and
tries again.

Without a `path`, the allowlist gate reports what is allowed rather than
judging a specific file. "What can I touch" is the question that actually
precedes a deploy.

### Shared arithmetic, not copied

`rateLimitState()` and `pathAllowed()` are exported from
`server/finance/ventures.js` and used by both the authorizer and the report.
Re-deriving the caps in a second place would have been quicker and would have
drifted, and a readiness report that disagrees with the gate it describes is
worse than no report at all: a team told it is clear and then refused stops
believing either, and the next thing it does is guess.

### The agreement test

`readiness.test.js` walks a venture through every state it can be in —
nothing set up, repo linked but disabled, fully enabled, halted, killed — and
asserts at each step that `ready` and "the authorizer does not throw" are the
same thing, in both directions.

Verified the way the daily-cycle parity test was: by injecting a divergence
(forcing `ready: true`) and watching the test fail. It does.

### It knows which gates a PR skips

`open_pull_request` and `revert_commit` deliberately do not require an approved
plan, so `check_ready` leaves that gate out when asked about them. That is not
cosmetic: the report is what an agent reads before deciding whether to propose
or to land, and one that hid the difference would send it back to asking
permission for the one thing that does not need it.

## Did anyone use it?

This company measures its own cost to the cent — every model call, every
token, priced and capped — and measured its product's use not at all. That is
the wrong half of the equation to know exactly. A venture with a linked repo, a
green deploy and zero users looked identical, in every view this app had, to
one that was working.

`server/ventureUsage.js` is the receiving end, and it was built deliberately
*before* the venture launches. Usage is the one number that cannot be
backfilled: a request that was not counted when it happened is gone, and "we
had customers that first week but no idea how many" is a permanent hole in the
only evidence that matters.

### Three states, not two

The distinction the whole module exists to preserve:

| State | What it means | What to do |
|---|---|---|
| **Not reporting** | Nothing is counting | Wire it up, or find out why the deployed code isn't calling home |
| **Silent** | Counting, and nobody is calling | A demand or distribution question. Not one more feature |
| **Used** | Real calls from real callers | Now the numbers mean something |

"Not reporting" and "silent" look the same from outside and lead to opposite
next actions — one is an engineering problem, the other is a business one.
Collapsing them sends the team to fix the wrong thing.

That distinction was almost lost to a one-line bug: minting a key creates the
venture's record, so `usageSummary` checking for the object's existence made an
un-instrumented venture read as "counting, and silent". The test caught it.

### A key that can do one thing

Ingest is the first endpoint in this app a machine outside the company calls,
and the only one not authenticated by the founder's app token. A venture's
deployed product holds a per-venture key that can increment that venture's
counters and nothing else. Handing it the app token instead would mean a
compromised product could disable the kill switch.

No agent tool can read the key. The founder mints it from the Ventures panel
and puts it in the venture's own deployment environment; the agent writing that
venture's code writes `os.environ["JARVIS_USAGE_KEY"]`, which needs the
variable's *name* and not its value. An agent that can read a credential is an
agent that can commit one.

### Counters, batched

Per-day counters rather than an event log: a product that succeeds would
outgrow this server's disk in a month, and nothing anyone asks — how many
calls, from how many customers, failing how often — needs the individual rows.
Ninety days kept, so the file stays small forever.

Reports are batched rather than per-request. A product calling this server once
per inbound request would make this server its latency floor and its
availability ceiling, which is an absurd thing to do to a product for the sake
of a counter. The venture accumulates and flushes on its own schedule, and a
flush that fails is dropped without the customer noticing.

The distinct-caller set is capped at 500 per day. It is the one unbounded thing
here, and past the cap the count keeps rising while the identities stop being
recorded — the right thing to lose first.

### In the context, not behind a tool

`buildUsageContext()` puts one line per deployed venture into the shared
business context, with the silent and unmeasured ones sorted first. The agent
most likely to need this number is the one least likely to think of asking for
it, and a week of silence on a deployed product is the most important sentence
in that context — buried under a table of zeros, it gets skimmed past.

`check_usage` on the CFO and the Engineering Lead gives the detail on demand.
Zero calls comes back as a finding, in those words: *silence is a finding, not
a gap in the data.*

## READY: the founder's half of the same question

`check_ready` answered "what is actually stopping you" for the agents. The
founder — who had asked that exact question, in those words, about why the team
was constantly blocked — could not reach it. `VENTURES` says what a venture is
*allowed* to do; nothing said what was stopping it right now.

`READY [ventureId]` on WhatsApp closes that. `BLOCKED` is the same command,
because that is the other word someone types at 7am.

Not `WHY`. A bare "why" is ordinary prose far more often than it is a command,
and hijacking it would swallow a real question meant for the team — the exact
failure that requiring a `v_` id in the other commands exists to prevent.

### Two audiences, two shapes

`formatReadiness` shows the open gates deliberately: an agent handed only
failures reads "everything is broken" whatever the text says, and the
difference between one shut door and eleven changes what it does next.

None of that transfers to the founder. They are not going to conclude the
company is broken — they asked one question, and a twelve-line audit with two
lines of signal does not answer it on a phone, it gets scrolled. So
`formatReadinessBrief` drops every gate that already passes and leads with
what they can type.

### What they can type, not what they must do

Each gate now carries a `founderCommand` alongside its `fix`. "Turn it on in
the Ventures panel" is a task; `DEPLOY ON v_123` is done before the phone goes
back in a pocket.

Only the gates a founder can genuinely open from a message carry one. A missing
`GITHUB_TOKEN` is a Railway variable, and pretending otherwise would be worse
than saying nothing — so those are still listed, under a heading that says they
are not a message.

A test asserts that every `founderCommand` the report suggests is one
`parseFounderCommand` actually accepts. A report that tells the founder to send
something the parser rejects is worse than one that stays quiet: they send it,
nothing happens, and they stop trusting the report.

### Who opens a gate that has no command

The brief once filed every gate without a command under "these need the
Railway settings". An unapproved daily plan has no command of its own (the
team submits a plan, then the founder approves it), so a plan gate read as a
server variable, and a founder was sent to a settings page for what was a
message. Each gate now says who opens it (`where`: `railway` for a server
variable, `team` for work the agents do or a gate that clears on its own,
`none` when nothing will) and, where the agent's fix would mean nothing to the
founder, a `founderFix` in their words. Only real variables go under Railway;
the rest go under "No setting needed". A plan waiting on the founder carries
`PLAN`, which shows it with APPROVE and REJECT.

That fix also found a bug: the plan gate read `.pending` off the plan
`getPlan()` returns, which never has that field, so a plan sitting on the
founder's phone was reported as "no plan is approved" to agents and founder
alike.

READY also says when a commit is blocked but proposing is not: "The team can
still open pull requests: proposing needs no plan." A venture that can only
commit after an approved plan is not a stuck venture, and saying it was is how
a founder spends a morning unblocking work that was never blocked.

### Pull requests only: `REVIEW ON`

`REVIEW ON <ventureId>` makes every change to a venture's repo a pull request
the founder merges. `deploy_code`, `deploy_changes` and `revert_commit` then
refuse and point at `open_pull_request`, which needs no daily plan, so the
setting routes work rather than stopping it. `REVIEW OFF` allows direct
commits again. It is for a venture whose code runs somewhere the founder wants
to read every change first: Happy Company runs inside other companies' Jira.

- `LINK` keeps it: re-linking is also how paths get widened, and a wider scope
  must not quietly drop the review.
- READY judges a review-only venture on proposing, which is all it may do, and
  never suggests `REVIEW OFF` as a fix.
- `check_ready` reports "Direct commits allowed" shut for a direct commit or a
  revert, and leaves it out for `open_pull_request`.
- `VENTURES` shows "pull requests only" next to the repo.

## The €1M gap, applied

The deep-research assessment (September 2026) found the company ahead of most
enterprise agent programmes on governance and behind every startup that ever
reached a million on everything commercial: no way to take money, no price in
code, no lawful basis for the emails it was built to send, no loop that fed
what it measured back into what it did. This section is what closed.

### Money in

`server/payments.js` speaks to Stripe over plain fetch — the same reason the
GitHub client does. `create_payment_link` on the Sales Manager makes a Checkout
Session from the price on record and the customer's expected volume; an amount
the agent made up is Project Vend's discount problem with extra steps, so the
amount is derived unless the founder agreed a specific figure.

`POST /api/payments/webhook` is the first endpoint here whose caller is a
payment processor. It verifies Stripe's signature over the raw body (stronger
than the bearer check, not weaker), books the payment to the ledger, moves the
payer to the `paying` stage, credits the agent that created the link, and tells
the founder. Idempotent on event id: Stripe retries, and booking a payment
twice is worse than missing it once.

### Price, in code

`PRICE v_123 149 0.02 page` puts a hybrid price on the venture record — a
monthly floor plus a per-unit rate, which is what the vertical-AI cohort
converged on while accuracy was still being proven. `monthlyValue()` is the
number the CFO could not compute before: the prospect who asked about 50,000
pages is worth €1,149 a month, and a million is 73 of her.

### The law around the emails

`server/outreachCompliance.js`. Every outbound message now ends with an
AI-authorship disclosure (EU AI Act Article 50, in force since 2 August 2026)
and an opt-out line, appended by the handler after the draft so no message
leaves without them however it was written.

An "unsubscribe" in any reply blocks the address before an agent reads it. A
blocked address cannot be emailed by any agent; only the founder lifts it. The
allowlist says who may be written to. The block says who refused. The person
wins.

German and Italian addresses — jurisdictions where B2B cold email needs prior
consent in practice — are refused unless `CONSENT v_123 email` has recorded
it. Matched on top-level domain, which is a known limit and why `BLOCK` exists
by hand. `LEGITIMATE_INTEREST_ASSESSMENT.md` at the repo root is the document
the founder completes and signs; the code cannot do that part and says so.

### The supervisor's tool

In Project Vend the change that made the shop profitable was a CEO agent with
an objectives tool that vetoed bad discounts. This company had the CEO and not
the tool. `set_objective` writes one measurable objective per venture, in the
outcome the customer pays for, and every agent sees the open ones in context
before the task list. `PIPELINE` shows them to the founder next to the deals.

### The loops

**The eval is kept.** `server/evalRuns.js` stores every run; the runner now
prints the agent beside each scenario so a failure has a role. The weekly
reflection opens with the latest failures and is asked, per failure, what the
agent did instead and what would fix it — Ng's error analysis, which nothing
else in the company performed. The eval runs itself every Sunday after the
reflection (`EVAL_WEEKLY=false` to stop), and the knowledge pages compile
after that.

**A reply wakes one agent.** `server/inboxWatch.js` polls the mailbox every
fifteen minutes (`INBOX_POLL_MINUTES`) and, when a known contact writes, runs
one narrow Sales turn — the Sales Manager alone, with only the tools a reply
needs, on a four-minute deadline. An unsubscribe wakes nobody and blocks the
address. A same-day reply is most of what closes a first deal, and the daily
cycle left prospects unread for 23 hours.

**Knowledge that compiles.** `server/workspace/knowledge.js` has the CEO
rewrite one page per active venture each week — what it is, where it stands,
what was learned and on what evidence, what is believed but untested, what
contradicts what. Published to the vault under `Company/Knowledge/` and kept
locally so the shared context actually contains it. A wiki nobody reads is a
diary.

### The register and the trace

Every graph node now carries `realActions` — the tools whose effect leaves
this server — and `evalPassRate` from the latest run, null for an agent no
scenario exercises. That null is the finding: an agent with no eval is an
agent whose judgment nobody has measured.

The runner records every action-tool call in the trace beside the delegations,
with the tool, the agent, whether the handler refused, and how long it took.
"Why did the team do that" now has an answer after the fact.

### Outcomes and economics

Usage reports carry `outcomes` — pages processed, documents extracted — the
unit the customer pays for and the number objectives are written in. Calls are
activity; outcomes are what the activity was for. `buildEconomicsContext()`
relates thirty days of model spend to revenue and paying customers, and says
nothing until there is revenue, then one line: above 1.0 per unit, the company
loses money on every sale.

### The studio gate

`propose_venture` refuses while an active venture exists and recurring revenue
is under `STUDIO_MIN_MRR_USD` (default 1000). One expensive thing, completely.
The studio was the right tool for choosing a venture and the wrong tool for
the next eighteen months.

The gate bounds the agents, not the founder. At first it refused both: asked
on WhatsApp to register Happy Company, the CEO was stopped by it, and the only
way round was to switch the gate off for everyone. `START <title> |
<one-liner>` (`server/channels/founderCommands.js`) starts a venture in
person, past the gate, the way `LINK` grants a repo past the pre-approval
list. It refuses a duplicate active title, so a message sent twice starts one
venture, and its reply says the gate still binds the team.

### Held

Exposing the venture's API as an MCP server waits for the API to exist. The
model tiers, the design partners, and sending `EVAL` for the first time are the
founder's, and no code changes that.

## Five turns against a wall nobody could see

The team shipped three files, then spent five turns failing to commit a fourth
— and one of those turns narrated a deploy it had not performed. The report
called it "purely mechanical execution, not design." That was right, and the
mechanism was three bugs in this repo, none of them in the agent.

### `LINK` handed a venture under construction a three-file week

`LINK v_123 owner/repo` passes no caps, so `linkRepo` used its defaults: **one
commit a day, three a week.** Three files is an afternoon on a product that
does not exist yet, and it was the entire weekly allowance. Every attempt at
`auth.py` came back:

> Weekly deployment cap reached (3/week) for this venture.

Those defaults were chosen when a commit was a rare and precious thing. They
are now 4/day and 20/week — still bounded, and `CAPS` moves either number in
one message.

### The refusal named a number and no door

Every other gate in `ventures.js` says what to ask the founder for: *the
founder turns this on in the Ventures panel*. The two cap refusals said only
that a limit had been reached. An agent that hits a wall with no door reads it
as a fault in itself, and tries again — which is exactly what happened, five
times. Both messages now name `CAPS <ventureId> <per day> <per week>` and say
plainly that re-attempting will not change it.

### One commit counted as one unit per file

The deployment log keeps a row per path, because "what changed" wants every
path. The caps were counting those rows. So a well-structured seven-file
commit cost seven times what the seven sloppy single-file commits it replaced
would have cost — `deploy_changes`, added to encourage coherent changes, was
the most expensive way to use the repo.

`countableTimes()` now collapses rows sharing a `commitSha` to one. The log is
unchanged; the cap counts acts.

Two further defects fell out of fixing it, both found by the tests rather than
by reading:

- **`authorizeDeploymentOfPaths` checked headroom for one and consumed N.**
  Every per-path call read the same pre-commit state, saw room for one, and
  passed — four of headroom admitted a six-file commit and recorded seven
  against a cap of five. The per-path gates (allowlist, plan) still run per
  path; the cap runs once, for one commit.
- **The checks-overdue gate counted rows too.** A seven-file commit read as
  seven and tripped a limit of five on its own — with no check run to clear it
  against, because the CI workflow was one of the files still unwritten. That
  is a deadlock, and it was one commit away from being the next blocker.

### A claim of work is now checkable

One turn reported deploying with no tool call behind it. A person caught it.
That is luck with a good habit attached, not a control — and the
`reporting-status` skill asking agents not to do it is a request, not a rule.

The runner records every action-tool call in the trace. `server/claimCheck.js`
reads a turn's text against that list and flags one shape only: the reply
asserts a real-world act was completed, and no successful action of that kind
happened in the same turn. Honest refusals, plans, and accurate summaries of
several commits all pass; a delegation to six specialists about a deploy does
not vouch for a deploy.

The warning goes at the *top* of the daily report email, before the report. A
warning that the report may be wrong is not a footnote to the report.

## The team could not read its own build logs

`run_checks` reported a failed run as the name of the step that failed — "Run
tests" — plus a conclusion and a link to a GitHub web page. No agent has a
browser. The error itself never reached the reply.

So a red build could only be answered with a theory. And in this company a
theory is expensive: testing one costs a commit against the venture's cap,
which is how five turns went into a guessing loop over a build failure whose
cause was one line of log:

```
src/test_auth.py:23: from src.auth import (
E   ModuleNotFoundError: No module named 'src'
```

That is not recoverable by reasoning. `pytest src/` under the bare console
script does not put the working directory on `sys.path`; `python -m pytest`
does. The tests passed locally and could not pass in CI, and nothing in the
tool result said why.

`jobLogTail()` now fetches the failing job's log and `failureSummary()`
attaches it, so `run_checks` returns the error text with the failure. Three
details earn their place:

- **Timestamps are stripped.** Every Actions line carries an ISO prefix that
  costs tokens and tells an agent nothing.
- **The cleanup epilogue is trimmed.** A run ends with a dozen lines of git
  plumbing and a Node deprecation warning, so an untrimmed 40-line tail is
  mostly noise and the error scrolls off the top. The tail now ends at the
  last line of real output.
- **A log that will not download comes back as `null`, never as a throw.** A
  missing log is worse than having one; it is not a reason to turn a red build
  into an error the agent cannot act on at all.

The reply also now says what to do with it: *that is the actual error, read it
before proposing a cause.* The evidence and the instruction to prefer it over
inference are the same fix — `diagnosing-a-blocker` has said so in prose since
the beginning, and prose was not enough while the evidence was unreachable.

This is the fifth capability in this codebase found sitting behind a door
nobody could open, and the most expensive of them: it did not remove an
ability the team had, it made every build failure cost a commit to diagnose.

## Every refusal names a way forward

The deployment cap refused with *"Weekly deployment cap reached (3/week)"* — a
number, and nothing else. An agent that hits a wall with no door reads it as a
fault in itself and tries again. Five turns went that way, and one of them
ended in a claim of work that had not happened.

That shape has now appeared five times in this codebase under five different
names. Fixing the sixth instance when it arrives is not a strategy, so
`refusalQuality.test.js` makes it a rule: **a refusal thrown by the gate layer
must tell whoever reads it what would change the answer.** Four things count,
and one of them is honesty about there being nothing:

1. **Something the founder does** — a named WhatsApp command, an environment
   variable, or "the founder needs to…". The agent can then ask for exactly
   that instead of guessing.
2. **Something the agent does** — "call `run_checks`", "submit a plan".
3. **Nothing, said out loud** — "nothing will change this", "wait it out; it
   clears on its own". A closed door is fine. A closed door with no sign is
   not.
4. **A description of malformed input** — "ventureId is required" already
   tells the caller what to fix.

The test scans `ventures.js`, `killSwitch.js`, `dailyPlan.js`, `spend.js` and
`probe.js` for every `throw new Error(...)`, reading the raw expression rather
than the evaluated string, because the question is whether the *wording*
offers a remedy. Two of its own cases guard the guard: one proves the
extractor captures whole multi-line throws rather than first lines, and one
proves every listed file is actually being read — a path typo would otherwise
make the whole thing a silent no-op.

On its first run it found **25 dead ends**, every one a blocker waiting to
happen. All 25 now say what to do:

| Was | Now says |
|---|---|
| `Venture not found` | …check the id against the business context, where every venture is listed |
| `must be active to deploy (is killed)` | …nothing will change this — a venture that is not active cannot act |
| `"x" is outside the allowed scope` | …ask the founder to widen it with `LINK <id> <owner/repo> <paths>`, naming this exact path |
| `Too soon after the last deployment` | …wait it out; it clears on its own. Do the next piece of work meanwhile |
| `Link a repo before enabling deployments` | …the founder sends `LINK <id> <owner/repo>` |
| `All real actions are halted. <reason>` | …the founder lifts it with `RESUME` |
| `"host" is not a public address` | …the origin is founder-set, so this is not something to work around |

Two of the original 25 turned out to be false positives — `spend.js` already
said *"Raise DAILY_SPEND_CAP_USD"* and `probe.js` builds its messages through
a `fail()` helper, so a bare `throw new Error(message)` is judged where the
wording is actually written. The patterns were widened rather than the
messages changed; a guard that flags good work teaches people to ignore it.

### Why this rather than another skill

`diagnosing-a-blocker` has asked agents to read the evidence since the first
week, and the team still guessed — because the evidence was unreachable and
the refusal was silent. A prompt is a request. This is the rule, and it fails
the build.

## The veto, the trace, and the door agents come through

Three things the €1M report asked for that were still outstanding after the
first two batches. One of them was a gap I had left in my own work: the
supervisor got the objectives tool and never got the veto.

### A rule the CEO can enforce, and one that needs no CEO at all

Project Vend's shop went from losing money every week to profitable, and the
change with the clearest causal link was a CEO agent who **vetoed** improper
discounts. This company had the CEO, the objectives and no veto. The only
thing that could say no was the founder, once a day, at plan-approval time —
which catches *"the plan does not cover emailing Ada"* and cannot catch *"the
plan said email Ada, and the email being sent offers her 60% off"*.

`server/review.js` adds two layers, deliberately different in cost:

**The price floor is arithmetic.** A payment link below what the venture
charges is the company giving its product away, and arithmetic does not need a
model. `priceFloorRefusal()` runs inside `create_payment_link` before anything
reaches Stripe. Free, always on, and there is no wording a customer can use to
get past it. Per the rule above, the refusal names the door: discounting is
the founder's decision, and `DISCOUNT v_123 99` is how they make one. It holds
until `DISCOUNT CLEAR v_123`, and a link below even the approved floor is
refused too.

**The review is judgment, so it costs a call.** `reviewOutbound()` asks the
CEO, on the cheap tier, whether one outbound message serves the open
objectives — after every other gate has passed and before the message leaves,
the last moment where saying no is free. It is opt-in (`CEO_REVIEW=true`) for
two reasons: a company with no revenue is protecting nothing, and a review
that fires on every draft becomes a rubber stamp.

Two properties are tested harder than the happy path. **A veto has to be the
easy answer**: the model is asked for one word, and anything that is not a
clear `VETO` passes, because a reviewer that has to argue its way to *yes*
blocks good work. And **the reviewer can never take the company down**: a
review that errors approves, logs, and reports `reviewed: false` rather than
claiming it looked. An unreachable supervisor must not become an outage — the
deterministic floor is still standing underneath it.

### Spans the rest of the world can read

The internal action trace answers *what did this company do today*. It cannot
answer *why was this turn slow* or *which agent burns the tokens*, and it
speaks a vocabulary only this repo knows.

`server/telemetry.js` emits the OpenTelemetry GenAI spans — `invoke_agent` per
agent turn, `execute_tool` per action — named exactly as the semantic
conventions name them, so an off-the-shelf backend groups them with no mapping
layer. A trace id is minted at the top of a run and threaded down through the
delegations, so a CEO turn and the four specialist turns it spawned are one
tree rather than five unrelated spans.

OTLP/HTTP JSON over plain `fetch`, no SDK — the same reasoning as the GitHub
and Stripe clients. Inert unless `OTEL_EXPORTER_OTLP_ENDPOINT` is set, which
matters more than usual: there is no observability backend today, and
telemetry that had to be configured before the app would run would be a vendor
decision smuggled in as a feature. Spans are batched, sent fire-and-forget,
and **dropped rather than retried** on failure — a queue that grows when the
collector is down is a memory leak in exactly the conditions where the server
is already unwell.

### The product a buyer's agent can call

In 2026 a prospect's first contact with an API is increasingly their own
assistant trying to use it. This repo has known that from the inside for
months — `server/agents/mcp.js` is how *these* agents reach other people's
services. The inverse was missing: nothing said how someone else's agent
reaches ours.

`MCP v_123 https://api.example/mcp` records the endpoint on the venture, and
the outreach context puts it in front of the team next to the price and the
booking link — so when a prospect asks how their tooling would call the thing,
the answer is in context rather than in a chat log. `https` only: an endpoint
quoted to a customer over an unencrypted connection is not one worth having,
and nothing in this app should ever guess a URL.

The 20th skill, `exposing-an-api-to-agents`, is the other half — what to
expose, how to name it, and why a tool description is now sales copy read by a
machine.

## The rehearsal

Everything on the outreach path is gated, footnoted, capped and reviewed. None
of it had ever run. The first end-to-end execution of that chain would have
been the moment a real prospect received a real email — the worst possible
time to find out that SMTP is misconfigured, the footer renders badly, or the
CEO vetoes every draft.

`DRYRUN <ventureId> <email>` runs the real pipeline against the real
recipient and delivers the result to the founder instead of to the prospect.
`DRYRUN <ventureId> <email> | subject | body` rehearses the founder's own
words; without them a plain sample draft is used, because the thing under test
is the pipeline and clever copy would only make the review harder to read.

Three properties make it a rehearsal rather than a demo.

### The gates are the same gates

`authorizeOutreach` used to be a straight-line function that threw on the
first problem. That is exactly right for a send — fail closed, say one thing,
stop — and exactly wrong for a founder asking *would this actually go out?*,
who would need six attempts to discover six shut gates.

So the gates became a list. `outreachGates()` evaluates all ten and returns
them; `authorizeOutreach()` runs the same list and throws the first shut one's
reason, word for word. A test asserts the two can never disagree, because the
whole value of a green dry run rests on that. A copy of the gate logic would
have rehearsed the wrong code — which is the same failure as a prompt that
asks for what the code should enforce, wearing a different hat.

A gate whose precondition is missing reports *not checked* rather than a
verdict. "Not checked" and "checked and fine" are different answers.

### Nothing is consumed

No cap is spent, no contact history is written, no profit share is credited.
The cooldown especially: a rehearsal that recorded itself would lock the
founder out of a real send for a minute afterwards, and three rehearsals in a
row would have been impossible.

### The prospect's address is evaluated and never delivered to

`sendOutreachDryRunEmail` takes no recipient parameter. Not "takes one and is
careful with it" — there is no argument to get wrong, which is the same
reasoning that made the price floor arithmetic instead of a prompt.

### What it caught

The refactor tripped `refusalQuality.test.js` immediately:
`throw new Error(shut.reason)` reads as a refusal with no way forward. It is
actually a re-throw of text written ten lines above, the same shape as
`probe.js`'s `fail()` helper — so the extractor was widened to skip a bare name
or a property read off one, and a new test pins the exemption to exactly that
so it can never grow into a hole. The guard flagging its own author's refactor
is the intended behaviour; being able to tell that from a real finding is why
the exemption is narrow.

## Giving the Venture Studio something to check with

A deep research pass asked whether the venture team was equipped to research
what it proposes. It was not, and the shape of the gap was specific enough to
fix precisely rather than generally. `reports/Venture research capability
gaps.md` carries the full answer; this is what changed in the code.

Of six Studio agents, two held research tools, capped at four searches and four
fetches each — about sixteen lookups behind a decision to start a company.
Anthropic's published heuristic for a task it classes as complex research is
10–15 tool calls *per subagent*, and their variance decomposition puts token
volume at ~80% of research quality, tool-call count at ~10%, and model choice
at ~5%. The cap was spending the cheap term to save the expensive one.

Worse, the three agents whose judgement decides anything — the Business Case
Analyst, the Validation Critic and the Venture Partner — held none.

### The search budget, and a pin that had drifted

`SEARCH_MAX_USES` and `FETCH_MAX_USES` now default to 15 and 10 and are read at
call time, so the founder can move them from Railway without a deploy. And
`web_search` was pinned to `web_search_20250305` while `web_fetch` sat on the
current `web_fetch_20260209` — eighteen months stale on the highest-leverage
tool in the company, in a file whose own header warns that a stale type is "a
400 that names a field nobody set."

### A calculator, not a bigger model

The Business Case Analyst sizes markets on the cheapest model in the company,
and that sounds like the defect until you read what small models actually get
wrong: they follow the right reasoning steps and then miss the sums, with
logical error rates climbing as the numbers get messier. That is
arithmetic-in-weights. Promoting the agent would cost roughly 15x and buy the
~5% that model choice explains; a calculator costs nothing and fixes the part
that was broken.

`arithmetic.js` is a recursive-descent parser rather than `eval()`, because the
expression arrives from a model and `eval()` on model output is remote code
execution with extra steps. Percent is postfix — `500 * 20%` is 100 — because
that is how a business case writes a conversion rate, and reading `%` as an
infix operator made the natural spelling a syntax error, which is how a
calculator ends up unused.

### A critic that can open a source, without changing model family

The obvious way to give the Validation Critic retrieval was the hosted
`web_fetch` tool, and it was the wrong one. A hosted tool cannot travel to
another provider, so attaching one silently promotes the agent onto Anthropic —
and the critic's cheap non-Anthropic model is the one thing about it the
evidence supports, because the measured multi-agent failure is *every role
running on one model*. So the fetch happens in this server (`claimVerify.js`)
and the tool is an ordinary action any provider can be handed. A test asserts
both agents stay off Anthropic, because this is easy to undo by accident.

Verification needs no search API and costs nothing: the claim arrives carrying
the URL it came from, and the only question is whether that page says what the
claim says it says. A source that will not open is a verdict, not an error.

The input contract changed with it. The Venture Partner now hands the critic a
numbered claim list with URLs rather than the finished case — the MARCH result
is that a checker validates propositions *in isolation*, deprived of the
proposer's output, and the cross-cutting pattern in that literature is that
every measured verification win has that property and every measured failure
lacks it. A critic reading your write-up grades your write-up.

### Sizing that can be checked

`propose_venture` now asks for an enumerable bottom-up SOM — a countable set of
accounts, where the count came from, times a defended ACV, times a justified
win rate — and names the "we capture 1%" fallacy as unacceptable. Published
figures for the same market differ several-fold between reputable firms, so
citing one is picking a side rather than sourcing a fact. At the $1M bar the
arithmetic is small enough to write out in full.

### What the parity test caught

`dailyCycleParity.test.js` failed immediately, because it pinned the Studio's
tool list as the literal `['propose_venture']`. That checked the roster of the
day rather than the property, so it now runs the same wired-or-barred check the
company side runs, plus its mirror: no handler served that no agent holds. The
two inline studio handler maps became one exported `studioActionHandlers()` —
a map that is a literal at each call site is a map that drifts, which is the
exact failure that test exists to catch.

### What none of this fixes

Willingness to pay, urgency and budget ownership are not written down anywhere,
for any unlaunched product. No retrieval budget reaches them and no database
sells them. Every "path to €1M" the Studio produces remains an assumption chain
in the shape of a forecast until someone talks to ten named buyers. The
engineering above raises the Studio from confident narration to competent desk
screen; the last step is not an engineering step.

## "There is no clear proactivity"

The founder's words, after a daily report in which every go-to-market action
was addressed to him. It read as a team with no initiative. It was not. Two
structural facts made proactive selling impossible, and the report was what a
competent team produces when it can see the right move and cannot perform it.

**Nobody who sells could see the internet.** `RESEARCH_TOOLS` reached the
Solutions Architect and the SEO Specialist — one technical role, one content
role — and nobody in the commercial line. So when the CMO recommended "direct
outreach to people already hand-rolling this problem in public", that was work
no agent in the company could do. The only honest thing left was to recommend
the founder do it, which is what every GTM section of every report had been
doing.

**And the pipeline refused a lead without an email.** `updatePipeline` opened
with `if (!address.includes('@')) throw new Error('email is required')`. A
prospect found the way prospects are actually found is a username and a URL.
The company's only representation of a customer demanded the one field you do
not have at discovery time, so the list could not be recorded even if it could
have been found. Faced with that, the team set an objective with a due date —
scheduling is what is left when acting is impossible.

Both are the same disease this file has now documented seven times: a
capability behind a door nobody can open. The tell is always identical — the
failure looks like judgement from the outside.

### The fix, and why it was those two agents

The Sales & Commercial Manager and the CMO got `RESEARCH_TOOLS`. Both already
ran on the frontier tier for other reasons, so attaching hosted tools changed
no model and cost nothing. The Marketing Manager did not, deliberately: it runs
on the cheap tier, and a hosted tool would have promoted it at roughly 15x for
a role that writes copy rather than finds people. An unexplained omission is
how the next person "fixes" something by accident, so it is explained in the
code and asserted in a test.

A lead can now be keyed by a `handle` — a GitHub username, a forum handle, a
profile URL — with the `source` that found it. The email stays required for
*sending*: `authorizeOutreach` is untouched and a handle can never match an
allowlist. Finding someone and writing to them are different acts, and only the
second reaches a stranger. Tests assert both halves of that seam, including
that a handle-keyed lead becomes writable the moment a real address lands on
the row.

Finding the address later moves the row rather than duplicating it. That is the
normal path, not an edge case: a list that silently double-counts everyone it
successfully researched would be worse than no list.

### The instruction that follows from having the tools

> Never end a turn having recommended that someone build a prospect list —
> build it; the tools are yours and the founder is not a research assistant.
> And never report a segment or a channel you have not looked at: "developers
> who travel" is a guess until you can name five of them and link to what each
> one said.

A prompt is a request and code is a rule, so the prompt is the smaller half of
this change. But it is the half that closes the loop: the tools arrived, and
without it the habit of recommending would have survived them.

### The one still hiding in the same report

*"Bonus find: full API-key auth + FastAPI layer already exists — nobody had
flagged it."* A week went into building auth that was already written. Same
disease, engineering lane, and the read-the-repo tools that should have caught
it landed only recently. Worth watching whether the next instance is caught by
them or by accident.

## The week spent building what was already committed

From the same report that prompted the section above, filed as good news:

> Bonus find: full API-key auth + FastAPI layer already exists — nobody had
> flagged it.

A week went into writing an auth layer that was in the repo the whole time.
Nobody had flagged it, and nobody could have. `list_repo_files` had existed for
a while — but **a tool only helps an agent that already suspects it needs one**,
and an agent about to write a file from scratch has no reason to suspect
anything. The capability was present; the door was one nobody thought to open.
Eighth instance.

A guard on the commit would not have caught this. The team never got as far as
committing — they spent the week failing to create a file that already existed.
The catch has to land before the work starts, not at the write.

So the file list stops being an answer to a question and becomes a fact in the
room. `buildRepoManifests()` lists every file in every linked repo, once per
cycle, and `buildPerAgentContext` hands it to the three agents that build —
Engineering Lead, CTO, Solutions Architect. Nobody else pays tokens for it.
With `src/auth.py` on the screen, "let's build auth.py" is not a sentence
anyone can write.

### The distinction the whole thing turns on

An unreachable repo must never read as an empty one. Those are the same
sentence to a reader — a blank list — and one of them means *go ahead and build
it*. So the four states are four different messages:

| State | What it says |
|---|---|
| Files found | the list, plus "open it with `read_repo_file` first" |
| Repo genuinely empty (409) | "exists and is empty. Nothing has been built yet." |
| Branch missing (404) | "a list of nothing, not an empty repo. Check the branch." |
| Call failed | "could not be listed. Treat what is in it as unknown — **not as empty**." |

A truncated listing says so too, so an absent path is never read as proof of
absence. Each of those is a test, because the failure they prevent is the one
that already cost a week and it does not announce itself.

One repo failing does not lose the others, and the whole call is caught at both
call sites: a GitHub outage must not take the morning down, since this is
context rather than a gate.

## Outreach written before it can be sent

The company could build a prospect list and could not email anyone: SMTP and
the allowlist are founder configuration, and until they exist every send
refuses. That left the commercial side with nothing to do but wait, which is
how a week produces a report full of recommendations and no work.

So drafting is separated from sending. `draft_customer_email` parks a real
message: no scope, no cap, no cooldown, because it reaches nobody and costs
nothing. The team can write fifteen tonight. The founder reads them on a phone
— `DRAFTS` to list, `DRAFT d1` to read one in full, `SEND d1` to release, `BIN
d1 <reason>` to bin it. Short ids because these are typed one-handed; a uuid is
something you paste and there is nothing to paste from in a WhatsApp thread.

### Approval is an extra gate, never a substitute for one

This is the rule the whole design turns on, and the one that would be easiest
to lose. Saying yes to a draft does not widen the allowlist, lift a cap, skip
the compliance footer or bypass the CEO's veto. `releaseDraft` calls the same
handler an agent calls, so every check runs exactly as it would have — the
founder's yes is a second opinion on the *message*, on top of the standing
grant, not in place of it. A queue that dissolved those checks would be a way
around them wearing a helpful face.

Tests come at that from several angles on purpose: approving a draft to an
address outside the allowlist still refuses, approving during a halt still
refuses, and a released draft spends the cap like any other send because it
*is* any other send.

### Approved and unsent is a normal state, not a failure

The usual reason a draft is stuck is that the mailbox was not configured when
the founder approved it. That is a fact about the world, not a verdict on the
message — so a refused send keeps the draft approved, records why, and leaves
it in the queue. `releaseApprovedDrafts()` runs in the daily cycle and sends
whatever can now go, because nobody is going to remember to come back and press
send on eleven messages the day the config lands.

The WhatsApp reply says as much rather than letting a refusal read as a
rejection: *"It stays in the queue and goes out on its own once that is fixed —
you do not need to approve it again."*

Two smaller decisions worth recording. A draft needs a real address, so a lead
that is still only a handle stays in the pipeline until someone finds one — and
the refusal says exactly that rather than just "no". And the queue is in the
agents' context, because a draft written yesterday is invisible to the turn
that starts today, and an invisible draft gets written again every morning.

## What the team went looking for

The measured confirmation bias in research agents is not in how evidence gets
interpreted. Across eleven models it sits in **which evidence gets selected** —
agents propose searches that confirm rather than falsify. That is why reading
the output cannot catch it: every citation shown genuinely supports the claim,
because the disconfirming sources were never retrieved. Ten searches beginning
"benefits of" and five beginning "why did X fail" produce write-ups that read
identically.

So `searchLog.js` records the queries. Captured from the model's own
`server_tool_use` blocks in the runner, not reported by the agent — a
self-reported search history is a claim, and the point of this file is to have
something that is not. The query text exists nowhere else: the hosted
`web_search` tool runs inside Anthropic's infrastructure and the agent never
writes its queries into its own answer.

`SEARCHES` shows the founder the last twenty-five with a `↯` against the ones
that went looking for the counter-case, and the daily report carries the ratio
above the report rather than after it, for the same reason the unsupported-claim
warning does: how the research was shaped decides what the conclusions are
worth, and it cannot be recovered by reading them.

The one case named out loud is a pass with **no** disconfirming query: *"the
citations would read the same way if the idea were bad."* That is the state the
output is structurally incapable of revealing.

Two deliberate limits. The classifier is crude regex matching, and it reports a
ratio rather than a verdict — there is no correct percentage, since a pass that
is *entirely* disconfirming never checked whether the thing works. And it is
explicitly not a score anybody is judged on: an agent could satisfy a regex
without changing what it looked for, and the day this becomes a target is the
day it stops measuring anything.

## Checking our own homework

Every fix this week — the search budget, the calculator, the critic's
retrieval, the enumerable sizing — was made on the strength of published
evidence about what goes wrong in research agents. None of it was measured
*here*. The published band for claim-level citation support runs **39% to 77%**
across deep-research systems, a fifty-three point spread, and this company had
no idea where in it sat.

`FACTCHECK` samples claims the team has actually written over the last
fortnight, opens the page each one cites, and asks whether that page says what
the claim says it says. The three dimensions are kept apart deliberately,
because collapsing them is how a system scores well on the easy two: does the
link resolve, is the page on topic, and does it support *this* claim. Models
are reliably good at the first two. The third is what separates systems.

The judge is the cheap tier on purpose — small models are measurably good at
verification against retrieved evidence, and it keeps a full pass affordable
enough to run more than once.

### Three ways it refuses to flatter itself

**An unparseable judgement is never support.** If the model answers "well, it
depends", that is `UNJUDGED` and it leaves the denominator. Defaulting it to
SUPPORTED would inflate the only number the file exists to produce.

**An unreachable source is not a failed claim.** Dimension one failing makes
the other two unanswerable rather than false — blaming the claim for the
network would be measuring the wrong thing. Those are reported separately, with
the observation that a citation nobody can follow is not much of a citation.

**"Nothing could be judged" never renders as 0%.** `supportRate` is `null`
rather than zero in that case. The two are different findings and one of them
is an indictment; a number that conflated them would be worse than no number.

And the rate is always printed against the 39–77% band, because a bare
percentage means nothing without knowing what good looks like.

### What it cannot see

It measures claims that carry a citation. A confident sentence with no URL
attached is invisible to it — and that is the more dangerous kind. `claimCheck.js`
catches a different slice (claimed real-world acts with no action in the
trace). Neither substitutes for the other, and an empty result is reported as a
finding rather than a blank: an uncited claim cannot be checked by anyone,
including the team that made it.

## One pitch a morning

The founder asked for an elevator pitch every day at 8am — a revolutionary
idea, argued as if to an investor. The obvious build is a prompt and a cron.
That build fails in about three weeks, for a reason worth writing down.

Idea homogenisation in LLMs is **collective, not individual**: each person gets
more ideas, and everyone gets the *same* ideas. The effect **survives prompt
and temperature modification** — "be more original" does not fix it. And inside
a single context, early outputs constrain later ones, so a generator that never
sees what it said before circles the same attractor forever. Pioneer Square
Labs generated 160,000 candidate ideas, culled them to 10,000, and needed
automated near-duplicate detection as core pipeline infrastructure to do it: a
16:1 cull for similarity alone.

So the defence is structural rather than instructional. Past pitches go into
the prompt *and* every new pitch is checked against them by token overlap
before it is sent. The prompt half is not useless — it is just not sufficient,
and a generator with no memory is guaranteed to repeat rather than merely
likely to.

A repeat is re-asked once, with the match named: *"too close to SleepSync from
the 14th — a different buyer, a different problem, not the same idea renamed"*.
Naming it is what makes the instruction usable. A second repeat sends **no
pitch**, and says so:

> Both attempts came back close to "SleepSync", so nothing new was actually
> generated. That usually means the recent pitches have boxed the generator in,
> and a steer from you would break it out.

Sending the repeat anyway would be the easy behaviour and the wrong one: a
founder who reads the same idea twice stops reading.

**Chosen for the founder, not for the portfolio.** The pitch is judged on where
*this founder* can win: their skills, experience, contacts, languages, and what
they will still enjoy in year three. The live ventures are evidence of what they
are good at and a bonus when an idea compounds with them, not a boundary. The
generator is shown what the founder wrote about themselves (an `## About me`
section in `Steering.md`, the page the company already reads), what Honcho has
learned about them, and their standing direction as constraints. Each pitch has a
"Why you" slide naming the skill it uses and what they would have to learn or
borrow. Direction about prices and repos does not count as knowing the founder: if
there is no `## About me` and no memory, the email says "Why you" is a guess and
how to fix it, rather than presenting a generic idea as a personal one.

A pitch the model writes out as a tool call in text (Claude's `<invoke>` syntax) is recovered when the call is whole, and field spellings are normalised (`one_liner`, `oneLiner` and `one-liner` are one field: the tool asks for snake_case throughout, because its one camelCase field was the one models got "wrong"). The failure email also names the model that answered.

When there is no pitch the email says why: a model that wrote the idea as text
instead of calling the tool (it is told to call it on the second attempt, and the
email quotes what it wrote), or a failed model call (the error is named).

The similarity check is deliberately crude — token overlap, with startup filler
(`platform`, `agent`, `solution`, `market`) in the stopword list so generic
vocabulary cannot manufacture a match. Embeddings would be better and would
cost a call per comparison forever; this catches the failure that actually
happens, which is not a subtle paraphrase but the same idea with the nouns
swapped.

### Two things that keep it honest

**It cannot start anything.** There is no `propose_venture` in its handler map,
so a daily idea generator cannot quietly fill the portfolio, and the email says
as much out loud: *"This is a provocation, not a proposal."*

**Every pitch carries its own counter-case.** `what_would_have_to_be_true` and
`how_to_kill_it_this_week` are required fields. A daily "revolutionary idea"
generator is a hype machine by default — this codebase already has
`claimCheck.js` because claims outran reality once — and those two slides are
what make it worth reading on day thirty rather than day one. The path to €1M
must be arithmetic, not a TAM, for the same reason it must be on a venture
proposal.

It rides the existing 8am scheduler rather than a second one, and runs
*outside* the scope check that skips the Studio on a quiet day: the founder
asked for one every morning, and a provocation does not depend on there having
been company news. `DAILY_PITCH=false` switches it off. A failure never takes
the morning down — the report is what the founder actually needs.

### Two bugs the tests caught, both on the no-pitch path

The retry reached into the previous attempt's candidate to write its corrective
steer, which crashes when the first attempt produced nothing at all rather than
a repeat. And `formatPitchEmail` dereferenced a pitch that does not exist on a
no-pitch morning. Both live on the path nobody watches, which is exactly why
the no-pitch case got its own tests.

## Voice to voice, in the founder's own language

Half of this already worked. A WhatsApp voice note was downloaded and run
through Whisper, and the words reached the team — a founder could brief the
company while walking. The other half did not exist, and the gap was worse than
missing: the only text-to-speech in the codebase lives in the browser client,
speaking through the viewer's own device and unreachable from a webhook. So
somebody who sent a voice note *because their hands were full* got a wall of
text back.

And nothing handled language at all. A Spanish voice note was transcribed
correctly and answered in English, because every system prompt is written in
English and that is what the model matches. A translation was happening —
silently, in the wrong direction, and nobody asked for it.

### The outbound leg

`speech.js` synthesises the reply on the same `OPENAI_API_KEY` the
transcription already uses. That mattered: everything else here could be
finished and one missing credential would leave all of it inert.

Opus in an ogg container, because that is what WhatsApp renders as a playable
voice note. An mp3 arrives as a file you download, and that difference decides
whether the feature gets used at all.

This was the one part no test could settle. The unit tests prove the two-step
upload-then-send shape against a mock, and a mock will accept any bytes you
hand it — only Meta can say whether the container is really what it wants.
Confirmed in production on 2026-09-20: the first live voice note came back as a
playable voice note, not an attachment.

**The text always goes out; the voice note is added on top, never instead of.**
The spoken part carries the top of the answer and the message carries all of
it, so a TTS outage costs the audio and never the answer — losing a reply to a
speech failure would be a worse bug than never having built this. A cut
excerpt ends at a sentence and says "the rest is in the message", because a
voice note that stops mid-thought reads as a bug.

### Two mechanisms for language, because they fail differently

**Mirror** (the default) answers in whatever language the founder used, taken
from Whisper's own detection rather than a guess. When Whisper is not
confident, or reports a language this app has no name for, **nothing is
instructed at all** — a model told "reply in zz" will obey, so silence is safer
than a guess. An English question to an English-speaking team gets no
instruction either, since that would be tokens spent to change nothing.

**Pinned** (`REPLY_LANGUAGE=es`) answers in one language whatever comes in.
This is the actual translation case: brief the company in one language, read
the answer in another.

Either way, product names, commands and ventureIds are named as things *not* to
translate — a helpfully localised `v_1789201169411_ekka7z` would be useless.

The instruction goes in the prompt rather than through a translation API on the
way out. Translating a finished English answer produces English sentences
wearing Spanish words; idiom, register and the company's own vocabulary all
survive better when the answer is composed in the target language to begin
with.

One breaking change worth noting: `transcribeAudio` now returns
`{ text, language }` rather than a bare string, since the language is the thing
that makes answering in it possible. Both call sites and the existing test were
updated with it.

### Instance nine: the company that denied having ears

The first real voice note the founder sent was transcribed, understood, and
answered — with this:

> I can't "hear" anything — I only work from text, no audio or voice channel
> exists on my end.

Every mechanical part had worked. Whisper had run, the words had arrived, the
turn had executed. The only thing that failed was what the team knew about
itself, and that was the only part the founder could see.

The cause is one line of plumbing. `spokenIn` was threaded from the
transcription into the company turn, where it fed exactly one thing —
`replyLanguageInstruction` — which returns **an empty string for English**. So
an English voice note produced no context at all. The agents received ordinary
text, consulted their self-model, and reported accurately on what they could
see. They were not hallucinating. They were reading an input that had been
stripped of the one fact that mattered.

The tell was already in the code, two lines apart. An image arrives and gets
marked in history as `[sent an image]`. A voice note arrived and got nothing.
The image case had been thought through and the voice case had been assumed.

`spokenReplyInstruction()` fixes it by telling the team three things: that the
founder spoke rather than typed, that they were therefore heard, and that the
first `VOICE_REPLY_MAX_CHARS` of the answer are read back aloud — so the
conclusion belongs in the opening sentences, because a reply that builds to its
point loses the point to the cut. It returns empty for a typed message, which
is nearly all of them, so the cost falls only where the instruction is true.

Note what would *not* have caught this. Every test passed. The upload shape was
covered, the transcription was covered, the language mapping was covered. The
integration probe said the key was accepted. What no test asserted was whether
the team knew what had just happened to it — and a capability nobody is told
they have is a capability the founder gets told does not exist.

This is the same failure as the eight before it, one layer further in. Those
were capabilities behind doors the agents could not open. This was a capability
behind a door with no sign on it: open, in use, and unmarked.

### Instance ten: a research pass promised by an agent with no eyes

The voice fix shipped, and the next real exchange produced this offer from the
CEO:

> Want me to have CTO do a real pass on Amadeus's developer/partner API
> (self-service travel data access, cost, terms) and report back with actual
> findings?

The CTO has no web access. Four agents carry `RESEARCH_TOOLS` — the CMO, the
Solutions Architect, the Sales & Commercial Manager and the SEO Specialist —
and the CTO is not among them.

What makes this instance worth its own entry is that the capability was not
missing and the path was not broken. The Solutions Architect *reports to the
CTO* and can fetch the page. Every piece was in place. Nothing routed it,
because nothing told the CTO that the thing it lacked was held by somebody
sitting directly beneath it.

The cost of that gap is specific. The same reply that made the offer had just
refused to guess — "rather than me guessing at facts I don't have" — which is
exactly the judgment we want. Then it promised findings from an agent whose
only source is training data. Had the founder said yes, stale recall would have
arrived under a label the founder had been told meant fetched fact, and the
refusal to guess would have made it more credible, not less.

`buildResearchRoutingContext()` derives the note from the org chart rather than
writing it into each prompt, so moving search to a different agent cannot leave
a sentence behind claiming otherwise. Three outcomes:

- **Holds search itself** — nothing. The instruction would be false for it, and
  telling an agent it cannot see the internet is how you stop it looking.
- **Has a report that can search** — named explicitly, plus the one bar that
  matters: never promise the founder findings you intend to produce from
  memory.
- **Has reports but none can search** — told the shape of its own gap and to
  send the request back to the CEO rather than accept it. This is the CFO, the
  other name in that offer. Silence here is how an agent accepts a task it has
  no way to carry out.

A leaf gets nothing: it is consulted on its own subject rather than asked to
run a research pass, and the note on every specialist on every turn is a real
cost for an instruction they cannot act on.

The pattern by now is not about any one missing wire. It is that this company
keeps building working capabilities and forgetting to tell anyone they exist —
and an agent reporting honestly on a self-model nobody updated will mislead the
founder with perfect sincerity.

### Instance eleven: multilingual as a coin flip

The founder asked for a real multilingual voice experience. The path was
already built — transcription, language detection, a mirroring instruction, a
translation mode, a voice. Four separate defects meant it worked for some
languages and silently did the wrong thing for others, and no test noticed
because every test agreed with the code's own label rather than with the API.

**The detection never matched the lookup.** `transcribeAudio` documented its
return value as "ISO-639-1 where Whisper is confident". whisper-1's
`verbose_json` returns an English word — `"spanish"`, not `"es"` — and
`languageName()` read the first two characters of it. That made the whole
feature a coin flip:

| Whisper says | Read as | Result |
|---|---|---|
| `french`, `thai`, `japanese`, `korean`, `italian`, `russian`, `arabic` | `fr`, `th`, `ja`… | worked, by accident |
| `spanish` | `sp` | not in the table → answered in English |
| `german` | `ge` | not in the table → answered in English |
| `portuguese`, `polish` | `po` | not in the table → answered in English |
| `chinese` | `ch` | not in the table → answered in English |
| `dutch` | `du` | not in the table → answered in English |

The languages that worked did so because their English names happen to begin
with their own ISO codes. The one bug the feature exists to prevent — a Spanish
voice note answered in English — was alive inside it, and the tests all passed
`'es'` because they were written from the label.

`languageName()` now takes either form, plus Whisper's own alternative
spellings and BCP-47 tags matched **by shape** (`pt-BR`, `zh-Hans`) rather than
by taking a prefix, which is the distinction the original bug turned on.

**The voice was told the wrong language in the translation case.** With
`REPLY_LANGUAGE=es` and an English question, the text reply is Spanish while
Whisper reports `english` — and `english` is what the TTS was told to speak.
`spokenLanguage()` resolves pinned-beats-detected, so the voice now speaks the
language the words are actually in.

**The cut notice was hardcoded English.** A Thai voice note ended with an
English sentence in a Thai voice. That sentence appears at the one moment the
reply admits it is incomplete, which is the worst possible place to break the
illusion. Translated for the languages we can check, falling back to English
for the rest — a mistranslated apology is worse than a clearly foreign one.

**The length budget was script-blind.** 700 characters is about forty seconds
of English and several minutes of Chinese, because a CJK character is a
syllable or a whole word where a Latin one is a fraction of one. The budget is
now spent in units of speech: CJK weighted 3×, Thai and its neighbours 1.6×.
And the excerpt could not find a sentence break in those scripts at all — it
searched for `. ` with a trailing space, while Chinese writes `。` with none and
Thai writes no sentence punctuation and no spaces, so `lastIndexOf(' ')`
returned −1 for the entire string and the reply was cut mid-word.

What ties these four together is the same thing as the eight before: each piece
worked, and the seam between two pieces was never checked against reality. A
label said ISO-639-1, and everything downstream believed it.

## A real call, not a faster voice note

The founder asked to talk to the company rather than trade recordings with it.
That is not an extension of the voice-note path — it is a different
architecture, and the reason is a number the team published about itself:

> On it — recent answers have taken about 15 seconds.

That is the org chart working correctly. A CEO delegating to a CTO delegating
to a Solutions Architect is three model calls deep, and `TURN_DEADLINE_MS`
allows two minutes. Human conversation breaks down after roughly one second of
silence. **A live call cannot sit on the front of a fifteen-second pipeline**;
it would produce dead air and read as broken rather than as thoughtful.

So a call is answered by something else: one speech-to-speech model holding the
company's live state in its head, at about half a second a turn.

### The division of labour is the whole design

| Question | Answered by | Latency |
|---|---|---|
| What is CircadianAPI priced at? | The voice, from COMPANY STATE | immediate |
| What is waiting on me? | The voice, from COMPANY STATE | immediate |
| Should we go after Amadeus as a partner? | `ask_the_team` → the real org chart | ~15s, mid-call |
| Email this prospect | `ask_the_team`, and then the plan-approval gate | not on this call |

Anything already known is in the brief and answered instantly. Anything needing
judgment, research or an action in the world goes to the team — and the call
keeps going while it does. The answer arrives as a system turn mid-call and the
voice reads it out in its own words, in the language of the call. Those are
genuinely different questions and they deserve genuinely different latencies;
collapsing them into one is what makes most voice agents feel either stupid or
slow.

### Three things that are audible if wrong

**Interruption has two halves.** Cancelling the model is not enough — Twilio
has already buffered audio it will keep playing. Both have to be cut, or the
caller talks over a voice answering a question from several seconds ago. That
is the single most unnatural thing a voice agent does, and it is one line
(`clear`) away from happening on every call.

**Nothing can be sent before Twilio's `start` event** supplies the stream SID.
A media frame arriving first must not produce a reply.

**A promise made must be kept.** The caller was told the question was being
asked. If the company turn throws, silence afterwards is a broken promise they
have no way to detect — so the failure is spoken.

### What the tests found that review did not

Two real bugs, both caught by writing the test rather than by reading the code.

A `server.on('upgrade')` listener makes the process responsible for **every**
upgrade: Node only destroys unhandled ones while nobody is listening. The
original guard returned early for a non-matching path, which left the socket
open forever — a leak on any stray upgrade, invisible until the process ran out
of handles.

And `openRealtimeSession` throws when `OPENAI_API_KEY` is missing. That throw
was inside Twilio's message handler, so the commonest misconfiguration in this
whole feature would have taken the socket down with no explanation anywhere the
founder would look. It now ends the call and says why.

Neither was findable without standing a fake Twilio and a fake realtime
endpoint in front of the bridge, which is why `OPENAI_REALTIME_URL` is
overridable: an unreachable hardcoded default is a bug nobody can write a test
for.

### What a call costs, and why it is capped twice

Per-minute for as long as it stays open, on two meters at once — Twilio's and
the realtime model's. The model has no concept of a phone bill and will happily
talk until morning. So: a hard ceiling per call, a budget per day, and an
allowlist that fails closed on every uncertainty, including a withheld caller
ID. A dead line, though, is indistinguishable from a broken number, so a
refusal is *spoken* — "this number is not on the call allowlist" tells the
founder which variable to set, where silence tells them the feature is broken.

Every call ends with a transcript emailed to the founder. A call leaves no
record anyone can search, half of what gets said on one is a decision, and
speech is the medium where "I thought we agreed" does the most damage.

### Reaching for a phone company to prototype a conversation

The founder's question was one word long and it was the right one: *why Twilio?
This is a prototype.*

The reasoning behind the phone line was sound and pointed the wrong way.
WhatsApp calling is WebRTC over UDP; Railway does not accept inbound UDP; so
the media has to be terminated by somebody who does. All true — and the
conclusion drawn from it was an account, a card, a phone number, per-minute
telephony and a provider migration that would have rewritten the messaging path
just proven working in Spanish and French. To find out whether a conversation
feels right.

The Realtime API speaks WebRTC **directly to a browser**. Audio goes founder's
phone ↔ OpenAI. Railway is not in the media path, so Railway's UDP restriction
stops being a constraint rather than being worked around:

```
phone's browser  ⟷  OpenAI Realtime      (audio — the server is not here)
       │
       ├── POST /api/calls/token  →  mints a one-minute credential
       └── POST /api/calls/ask    →  the fifteen-second company turn
```

No telephony. No number. No migration. The server's only job on the live path
is the one thing a browser must not do, which is hold the key.

### What the server keeps, and why

The page gets an ephemeral token, never `OPENAI_API_KEY` — anyone who opens
devtools on their own phone would otherwise own the account. But the token is
the smaller half. The brief, the tools and the turn detection are all fixed
server-side too, because **a browser can be edited by whoever holds it**:
anything the page could choose is something an attacker could choose, so the
instruction reading *"do not agree to send anything, pay anything, or promise
anything to anyone outside the company"* has to be decided in `mintBrowserSession()`
or it is decorative.

One thing is deliberately *not* carried over from the phone line: the audio
format. `g711_ulaw` was Twilio's constraint — eight kilohertz, because that is
what a telephone is. A browser gets full-band Opus, which is the better-sounding
half of this whole feature, and pinning the phone codec here would have thrown
it away for no reason.

### Why multilingual is easier here than on a voice note

One model hears and answers in a single step. Nothing converts a detected
language into a string for something else to look up — which is the exact shape
of the bug that answered Spanish in English: `"spanish"` sliced to `"sp"`,
absent from the table, instruction empty.

That failure mode **cannot occur on this path**, and the capability is strictly
larger: a voice note gets one detected language for the whole note, where a
conversation can switch mid-sentence and be followed.

The phone line stays in the repo, off by default. It is the right answer for a
number a customer could ring, and the wrong answer for finding out whether any
of this is worth ringing.

## The customer desk, and the boundary that makes it safe

"Hello, this is the Circadian Health Desk, how can I help you today?" — in
whatever language the caller answers in.

The machinery is the conversation already built. What is new is that the person
on the line is **not the founder**, and that changes what may be in the prompt.

The founder's brief opens *"you are speaking with the founder, who owns it"*
and injects `buildCompanyContext()`: revenue to date, the pipeline, prospect
names, today's plan, what is waiting on approval. Point that at a customer and
the first person who asks how business is going gets the revenue figure and a
list of who else is being sold to. No jailbreak required — just a polite
question to a model that was handed the answer.

### An allowlist, not a filter

The desk is built by naming what a customer may hear, not by removing what they
may not:

```
Product          ← venture.title
What it does     ← venture.oneLiner
The problem      ← venture.problem
Who it is for    ← venture.targetCustomer
Price            ← describePricing(venture)
```

That is the whole of it. `marketSize`, `pathToMillions` and `agentNativeEdge`
sit on the same object and are strategy, not product, so they are absent —
and, more importantly, **a field added to a venture next month is absent too,
without anyone remembering to exclude it.**

A filter has to anticipate every field that should not go out and loses the
moment somebody adds one. An allowlist only emits what is named in it. The
mistake runs toward silence instead of toward disclosure, and there is a test
that writes a secret onto the stored venture and asserts it does not appear.

### The desk has no tools

`ask_the_team` is absent from a desk session, for two reasons that are
separately sufficient. Its answer is a company turn written for the founder and
would be read aloud to a stranger. And it is a way for anyone who can reach the
desk to make this company do work by asking it to.

### Four things it is told it cannot do

Each one is a specific, expensive failure rather than general caution:

- **No discounts.** The Project Vend failure on a phone call. A model asked
  nicely by a persuasive customer will give one unless told plainly it has no
  such authority — and told that saying so is not a weakness, or it apologises
  its way into one anyway.
- **No card numbers.** If a caller starts reading one out it stops them. A
  model that helpfully repeats a card number back has put it in a transcript.
- **No invented features or dates.** *A wrong yes on a call becomes a refund
  and a bad review* — that sentence is in the prompt, because the cost is what
  makes the rule stick.
- **No commitments.** It can take a request; it cannot make a promise.

### The language rule is about manners, not capability

The model can already handle the languages. What it needed telling is to
**never comment on which one is being used, and never ask the caller to repeat
themselves in another**. That is the actual customer-service failure — not
being unable to speak Spanish, but making a Spanish speaker feel like a problem
to be routed. It opens in `DESK_LANGUAGE`, because a greeting must commit
before the caller has spoken, and follows them from their first word.

### Instance twelve: the pitch that was never once presented

*"Pitch of the day: nothing new"* — every morning, for as long as the feature
had existed. The founder's question was whether the generator could even see
CircadianAPI, because the email also said *"no venture exists."*

Two separate things, and the smaller one first: that sentence was a fixed
disclaimer meaning *a pitch starts nothing*, and with a priced venture in the
portfolio it read as a claim about the portfolio. It now says what it meant.

The larger one is the pattern again, in its purest form so far. `generatePitch`
passed `present_pitch` as an **action handler** — the thing that runs when the
model calls the tool. But `runAgent` offers the model only the tools listed in
`agent.actions`, and `PITCH_TOOL` was never added to any agent. The prompt said
*"Call present_pitch once"* to a model that had no such tool. It could not
comply. `captured` stayed null on both attempts, and the honest fallback said
"nothing usable" — accurately, every single day.

The test suite passed throughout. Its stand-in for `runAgent` called
`actionHandlers.present_pitch` directly, never going through tool assembly, so
the tests exercised the handler and not the door to it. The fake agreed with its
author; the runner did not. Same shape as `"spanish"` → `"sp"`.

The fix clones the root agent for the run with exactly one tool — and not its
own `propose_venture`, so the promise that a pitch cannot create a venture now
holds at the tool list rather than only at the handler map. The new tests
assert on what `runAgent` is *handed*, which is the contract that was broken.

### And why the ideas were not linked to anything

They could not have been. The kickoff carried the previous pitches and nothing
else; the generator had no idea CircadianAPI existed, who buys it, or at what
price. `describeWhatWeAreBuilding()` now puts each live venture — one line,
buyer, price, whether anyone is paying — into the prompt, with an instruction
to prefer an idea that *compounds*: the same buyer reached again, the same
distribution used twice, the same data sold a second way. That is where an
agent-run company's edge is largest, because the first venture has already paid
for the door. Re-pitching a live venture under a new name is named as a repeat,
not a link.

### Instance thirteen: the phone line nobody could ring

Found by reading, not by a call — the founder chose the Twilio line for the
pilot and the wiring was re-read before handing over the steps. The webhook
Twilio posts to, `/api/calls/incoming`, verifies Twilio's signature inside the
handler; but the app-token middleware runs first and Twilio cannot send the
app token. On any deployment with `APP_ACCESS_TOKEN` set — which is every real
one — Twilio would have received 401 and the caller silence, and the first
live call would have been diagnosed as a Twilio misconfiguration.

The desk endpoints had been given their row in `SELF_AUTHENTICATED_PATHS` a
week earlier with the reasoning spelled out; the Twilio webhook, built on the
same pattern the same week, had not. The tests all exercised the handler
directly, which is exactly how a door in front of a working room stays
invisible. The row and a middleware-level test are the fix. The general lesson
from the desk paths applies unchanged: a path that authenticates itself has to
be *listed* as doing so, or the default guard closes it.

### Instance fourteen: the first live call, and the interface that had retired

The call was placed. Twilio's log showed the webhook answered in 118ms with
the right TwiML; Railway's log showed the rest: *"The Realtime Beta API is no
longer supported. Please use /v1/realtime for the GA API"*, and the call
ended after one second. Every test had passed, because the fake realtime
endpoint in the harness accepted whatever it was sent and emitted the beta
event names the bridge was listening for. The browser Talk tab shared the
same interface and the same fate; it was never tested against the live
endpoint after the retirement.

Not a door this time — a dialect. The bridge spoke the beta interface (the
`OpenAI-Beta` header, flat session fields, `response.audio.delta`); OpenAI
now only speaks GA (typed sessions, audio nested under `session.audio`,
`audio/pcmu` for μ-law, `response.output_audio.delta`, `/v1/realtime/client_secrets`
and `/v1/realtime/calls` for the browser). The documentation was unreachable
from the build environment, so the shapes were taken from OpenAI's own SDK
type definitions rather than from memory.

Two things changed beyond the wire format. The fake model in the harness now
emits GA names and the session assertion rejects every beta field by name, so
a regression to the old dialect fails a test instead of a caller. And the
lesson joins the ledger: a test fixture that mirrors what the code sends is a
test of consistency, not of correctness. The cure for that is not more
fixtures but one real call, early — the one that was finally made today.

## A language menu the desk did not need

The desk follows the caller's language from the first word, and the founder
was told so. They asked for a keypad menu anyway — *"For English, press 1"* —
because a caller can see a choice and can only trust a behaviour. That is a
fair reason, and the menu was built after the objection was raised once and
answered.

The one decision worth recording is *where* it plays. Twilio's `<Gather>`
speaks the lines with Twilio's own voices, in each language, before the media
stream opens. The realtime session is metered from the moment it connects, so
a menu played by the model would cost a session-minute of prompts before the
caller had said a word; a menu played by Twilio costs the call minute the
caller was already spending. The choice rides into the stream as a
`<Parameter>`, like the caller's number and the stream token, and becomes the
language the desk opens in. After that nothing changes: the desk still follows
the caller if they switch. No press, or a digit off the menu, means the
configured default — and the caller is never told they pressed wrongly,
because on a phone that is a sentence of scolding with no undo.

English, French and Spanish by default, in that order, because the founder
named them in that order and the digit a caller learns should not move.
`CALL_LANGUAGES` replaces the list; `off` removes the menu; a list of one is
off too, since one language is not a choice and a menu with one option is a
delay with a prompt. The second Twilio webhook
this adds, `/api/calls/language`, went into `SELF_AUTHENTICATED_PATHS` in the
same commit as the route — the row instance thirteen was missing.

### What the end-to-end run found

Before the founder's next live call, the whole flow was driven through the
real server with a fake Twilio on one side and a fake model on the other:
signed webhook past the app-token wall, menu, digit, stream, GA session,
lookup, ticket, hang-up, forged stream refused. Twenty-nine checks. One
failed, and it was not a wiring fault but a language one: the procedures are
matched on words and written in English, so *"quiero cancelar mi viaje y que
me devuelvan el dinero"* matched nothing, and a Spanish caller would have
been told there is no procedure for a refund. The brief had said *"call
lookup_issue with the problem in their words"* while the tool's own schema
said *"in English"* — two contracts, and the model had been reading the one
in the brief. Now both say English, translate, keep codes and names as said.
The same run showed the agency desk's tickets labelled *"Amadeus support"*,
the vendor default leaking through a field nobody had looked at. Both are
pinned by tests.

## A support desk for somebody else's software

The founder asked for a call centre that solves problems with the Amadeus
application, on a live call, in any language. The conversation half existed.
What a call centre needs on top is the thing no model has: **the procedures**.

A desk that answers from training data will confidently walk a travel agent
through steps that were true in 2023. On a support call a wrong step is worse
than no step — it costs the caller an hour and the desk its credibility. So the
desk knows exactly what is in its knowledge base and nothing else. It looks
procedures up mid-call with `lookup_issue`, gives them one step at a time, and
when nothing matches it says so and opens a ticket with `open_ticket`, which
reaches the founder by email. *"I don't have that one — let me log it and
someone will come back to you"* is a real answer. An invented one is not.

### Two boundaries, both structural

**It is not the vendor.** Amadeus is a real company. A desk that answers "this
is Amadeus" on a public number is impersonation, so the brief is written so it
cannot: *an independent support desk for people who use Amadeus; you are not
Amadeus, you do not work for Amadeus, and if asked you say so plainly.*
`SUPPORT_PRODUCT` makes it a Sabre desk or anyone else's; the sentence holds.

**It holds no company state.** Same allowlist discipline as the customer desk:
the founder's brief never enters the prompt, `ask_the_team` is never among its
tools, and what a prompt never contained cannot be leaked from it.

### The knowledge base is edited from a phone

It lives in the data directory, seeded with five triage procedures that are
labelled *example* until replaced — every one is "get the exact error, check
the environment, restart, then ticket", and none asserts an internal of the
product this code cannot verify. The founder teaches it from WhatsApp:

```
ISSUES
ISSUE Seat map blank | seat map blank, cannot pick seats | Check the segment is HK, then reopen the map.
ISSUE DEL 3
```

A file nobody can edit is a knowledge base nobody can grow, and the founder
has no terminal. Retrieval is token overlap, reusing the pitch de-duplicator —
the wrong tool for semantic search and the right one for forty entries edited
from a phone.

### One desk, three ways in

The browser Talk tab has a third option. The phone bridge answers as the desk
when `CALL_MODE=support` — and in that mode the allowlist does not apply,
because a help line with an allowlist helps nobody, while the per-call and
per-day caps still do, because they are what stop a public number becoming a
public bill. The founder's line stays the default: a misspelt `CALL_MODE`
cannot open the founder's assistant to whoever dials.

### The desk becomes the agency's own, and answers strangers on WhatsApp

The founder dropped the vendor case in one sentence: *"just make a travel
agency help desk … for someone that is calling you via WhatsApp."* Two things
changed, and neither is the conversation.

**Whose desk it is.** `SUPPORT_MODE=agency` (the default now) makes the caller
the agency's customer — a booking that never arrived, a flight to change, a
refund. The vendor persona stays behind `SUPPORT_MODE=vendor`. The one line
that differs between them is what the desk may promise, and for the agency it
is *nothing*: it can look procedures up and log a request; it cannot change,
cancel, refund, rebook or pay for anything on the call, and it is told to say
so plainly rather than imply it is done. A promise made on the phone that nobody
keeps is the complaint that ends up in a review. The seven starting procedures
are the calls an agency actually gets, and every one ends in a ticket rather
than a commitment.

**Who can reach it.** Until now the WhatsApp number talked to exactly one
person. Every other sender was dropped as *not allowlisted* — correct for a
founder's private line and useless for a help desk. `WHATSAPP_DESK=true`
routes strangers to the desk instead: text or voice note, answered the way it
arrived, in the language it was spoken in, with its own conversation history
per number.

What that path deliberately lacks is the point. It never parses founder
commands or plan approvals, never runs the company turn, never sees company
state. A stranger typing `HALT` is a customer saying halt, not the founder.
The transcription is shared with the founder's path — `hearMessage()` — so a
customer's Spanish voice note is heard exactly the way the founder's is, and
the `"spanish"`-to-`"sp"` class of bug cannot return on one path while fixed
on the other.

This is turn-based, not a call: a voice note in, a voice note back, about
fifteen seconds apart. The real-time version is the Talk tab today and a
WhatsApp call once the app runs on a host that accepts UDP. But it is a
conversation a customer can have on the number they already have, in their own
language, that ends with a ticket a person will act on — which is the thing
the founder asked to demonstrate.

### The desk, reachable by a bot that is not ours

The founder wants a second number on the IONOS AI Receptionist — IONOS's own
bot, on IONOS's own line — so two calling experiences can be tried side by
side. That bot cannot run this app's realtime session or its tools. What it
can do, on its higher plans, is call a URL mid-call.

So the desk's two abilities are plain HTTP behind their own key: look up a
procedure, open a ticket. Whichever bot is on the line, the caller gets the
same procedures and the same ticket in the same inbox. The key is deliberately
narrow — the usage-ingest reasoning again: hand a third party the app token and
their bot can disable the kill switch. And the surface is closed without the
key, because it emails the founder and there is no other guard.

Two honest notes are in the code. The request shape is forgiving — JSON or
form, fields under several likely names, a `spoken` sentence in every reply —
because IONOS's documentation could not be read from where this was built, and
a bot that can only speak a string should still be able to help. And nothing
here can probe the wiring: the receptionist's first real call is the test.

### A ticket is an email, and a missing email is not silent

*"When it opens a ticket, literally send an email to my mailbox with the
description."* It does — every ticket, from every way into the desk, through
the same transport that delivers the daily report, with the full description,
the caller, how to reach them and the language of the call.

The change here is the failure case. A ticket whose email did not go out used
to be saved quietly and logged where nobody looks. A ticket nobody was told
about is a note to self, and a mail that never arrived looks exactly like a
call that never happened. So the outcome is now written onto the ticket, and
said out loud: the desk tells the caller it may take longer, the API tells the
bot the team has not been notified, and `TICKETS` on WhatsApp shows the
founder every ticket with ✉️ or ⚠️ beside it — proof a ticket exists that does
not depend on the email having arrived.

## Grok, and the research agents reading X

The Market Researcher and the Scale Strategist searched the web and nothing
else. The web is where things are written up weeks after they are said; X is
where people complain about a product the day it breaks and where a trend is
visible before the article. Only xAI's API can search it, so Grok joined as a
sixth provider (`agents/xai.js`), behind `XAI_API_KEY`.

It does two jobs.

- **An `x_search` tool** for the two research agents (`xSearch: true` in
  `ideationTeam.js`). They have web search, which runs inside Anthropic, so
  they must stay on Claude and cannot use Grok's own hosted tool on their
  turn. Instead this server runs the search: the agent asks one question,
  Grok searches X over the last 30 days (or the days and accounts the agent
  names), and the summary plus the cited posts come back as the tool result.
  Each search is checked against the daily spend cap first and metered into
  it after: Grok's tokens at the tier's prices, plus xAI's search fee. It
  appears in the trace, and its question goes into the search log with an
  `[X]` prefix. Without the key the tool is not offered at all, rather than
  offered and always failing.
- **A `grok` tier**, like `reasoner` or `analyst`: assignable with
  `AGENT_MODEL_TIERS`, one of the providers MODE ECO picks by price, and one
  more backup when Anthropic is down.

The agents are told to report what posts say as opinion ("N posts say"),
never as a market figure. The Integrations panel checks the key and that
`XAI_MODEL` still exists at xAI, and names the current models when it does not.

## Six laws with a fine per message, checked against the code

A founder's checklist of legal traps that bill per user, per email or per
charge, each checked against what this repository actually does.

| Rule | What the code does |
|---|---|
| COPPA: a signup that never asks for age | Nothing here has a signup. Jarvis is the founder's own app behind a token; Circadian has no accounts and never asks for a name or age. Circadian's privacy page now says it is not directed at children and how anything kept for a phone is deleted. |
| GDPR: Google Fonts loaded from Google | No page loads a font, script or stylesheet from Google or any other third party. Both apps use the system font. |
| CIPA: session replay recording keystrokes | No session replay anywhere. Circadian's usage counts are sent from the server with no browser script (see `analytics.py`). |
| CAN-SPAM: commercial email without opt-out or postal address | Outreach already had the reply-to-unsubscribe, honoured automatically. Every message now also says who sent it, that it is commercial, and the postal address, and carries a `List-Unsubscribe` header, whose button the reply watcher honours by subject. **Without `COMPANY_POSTAL_ADDRESS` nothing is sent**, and the agent is told which variable is missing. |
| California automatic renewal: terms not by the button | A monthly checkout now shows the renewal terms beside Stripe's pay button. The customer is emailed them on the first payment with a cancel link: one button, no login, cancelling at the end of the paid month (`billingCancel.js`). A monthly link is refused while there is no contact address to name. |
| DMCA: no registered agent | Nothing here publishes content uploaded by users, so there is no safe harbour to lose today. The day a venture hosts user uploads, the founder registers an agent at copyright.gov ($6) before launch. |

None of this is legal advice. It is the floor the code will not go below.
