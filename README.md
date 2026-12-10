# SentinelX

A real-time bank fraud rule engine, built for the **RUET CSE Fest 2K27 AI Hackathon** (Mission 01, online preliminary).

The service receives the events of simulated banking nights, reads fraud rules written in plain English, keeps every account balance correct, and answers each event in the same HTTP request, even when events arrive out of order, twice, late or never.

## Live service

**Base URL:** https://sentinelx-ai-rxb2.onrender.com

| Endpoint | URL |
| --- | --- |
| Health check | https://sentinelx-ai-rxb2.onrender.com/health |
| Decide (`POST`) | https://sentinelx-ai-rxb2.onrender.com/decide |

## Contents

- [Live service](#live-service)
- [Tech stack](#tech-stack)
- [Setup](#setup)
- [API](#api)
- [Testing](#testing)
- [Deployment](#deployment)
- [How it works](#how-it-works)
- [Project structure](#project-structure)
- [AI models and coding assistants used](#ai-models-and-coding-assistants-used)

## Tech stack

| Part | Choice |
| --- | --- |
| Language | JavaScript (ES modules) |
| Runtime | Node.js 20 or newer (the Docker image uses Node 22) |
| Web framework | Express 4 (the only dependency) |
| Storage | In memory, one state object per `session_id`. No database |
| Rule reading | Hand-written deterministic parser, with an optional Gemini fallback |
| Tests | Node's built-in test runner (`node:test`) |
| Container | Docker (`node:22-alpine`) |

## Setup

### Prerequisites

- [Node.js](https://nodejs.org/) 20 or newer
- npm (comes with Node.js)
- Git
- Docker (optional)

### Install and run

```bash
git clone https://github.com/tjadnan1520/ruetcseFEST.git
cd ruetcseFEST
npm install
npm start
```

The server listens on port 3000. Check that it is up:

```bash
curl http://localhost:3000/health
# {"status":"ok"}
```

For development, `npm run dev` restarts the server whenever a file changes.

### Configuration

| Environment variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Port the server listens on |
| `GEMINI_API_KEY` | not set | Optional. Enables the Gemini fallback for unreadable rules |
| `GEMINI_MODEL` | `gemini-flash-lite-latest` | Optional. Model used by the fallback |

```bash
PORT=8080 npm start                 # macOS / Linux / Git Bash
$env:PORT=8080; npm start           # Windows PowerShell
```

No API keys or other secrets are needed.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Returns `{"status":"ok"}` with HTTP 200 |
| `POST` | `/decide` | Takes one event as JSON, returns one response |

### Example

Every night begins with a `SESSION_START` event:

```bash
curl -X POST http://localhost:3000/decide \
  -H "Content-Type: application/json" \
  -d '{
    "session_id": "S-001", "seq": 1, "type": "SESSION_START",
    "ts": "2026-12-10T22:30:00+06:00", "received_at": "2026-12-10T22:30:00+06:00",
    "config": {
      "night_start": "2026-12-10T22:30:00+06:00",
      "night_end": "2026-12-11T04:00:00+06:00",
      "hold_capacity_per_hour": 5,
      "gap_timeout_ms": 1500,
      "accounts": [{ "account_id": "A-113", "customer_id": "C-113", "balance": 80000 }],
      "rules": {
        "version": "R-1",
        "default": { "decision": "APPROVE", "reason": "NONE" },
        "rules": [{
          "id": "R-1", "priority": 10, "enabled": true,
          "text": "If the amount is 50000 Taka or more, hold it for the analysts as an account takeover, and keep checking the rest."
        }]
      }
    }
  }'
```

Response:

```json
{ "decision": "ACK", "reason_codes": ["NONE"], "matched_rules": [], "actions": [] }
```

### Errors

| Status | Codes |
| --- | --- |
| 400 | `MALFORMED_JSON`, `MISSING_FIELD`, `INVALID_FIELD`, `UNKNOWN_TYPE`, `UNKNOWN_SESSION`, `UNKNOWN_ACCOUNT` |
| 409 | `PAYLOAD_MISMATCH`, `STALE_SEQ` |
| 422 | `COMPILATION_FAILED` |

The full contract is in [problem_set/](problem_set/).

## Testing

```bash
npm test
```

This runs the parser, sequencing and end-to-end API tests, including concurrent bursts of payments.

To replay the official practice night (Night 0) against a running server and compare every graded field:

```bash
npm run night0                          # against http://localhost:3000
npm run night0 -- https://sentinelx-ai-rxb2.onrender.com   # against the live service
```

## Deployment

```bash
docker build -t night-watch .
docker run -p 3000:3000 night-watch
```

Any host that runs Node.js or Docker and provides HTTPS will work, with two conditions:

- Run exactly **one instance**. All state is in process memory, so a second replica would split the nights between them.
- Avoid restarts while a night is running, because a restart loses all state.
- Serverless platforms start several instances under load, so they do not meet these conditions.

## How it works

```
POST /decide
  -> validation   check every field, answer 400 errors
  -> session      put events back in seq order, repeat duplicates, give up on lost ones
  -> engine       decision pipeline: frozen -> funds -> rules -> hold capacity -> freeze -> apply
       -> rules      English text -> condition tree -> true / false
       -> features   counts, sums and "minutes since" over the night's history
```

### Event ordering

An event that arrives early waits until the missing ones show up. If they do not arrive within `gap_timeout_ms`, the service skips them and moves on; a copy that arrives later gets `STALE_SEQ`. A duplicate receives exactly the first response. Event processing is synchronous, so concurrent requests can never spend the same money twice.

### Reading the rules

Each ruleset is compiled once, when it arrives:

1. `outcome.js` extracts the decision, reason, freeze and stop flag.
2. `phrases.js` turns comparisons, value lists and time windows into tokens, so every remaining "and" / "or" is a real logical connector.
3. `structure.js` builds the `all` / `any` / `not` tree.
4. `leaf.js` maps each phrase to a keyword from the keyword table. Anything the table does not define is treated as a missing fact.

When several rules match, the most severe decision wins (DECLINE > HOLD > APPROVE), and `reason_codes` lists the reasons of the rules with that decision, in evaluation order.

### Known limitation

The parser is rule-based. It follows the wording conventions in the Rule Language document, but a phrasing it has not been taught is read as a missing fact.

## Project structure

```
src/
  server.js        starts the HTTP server
  app.js           routes and error handling
  validation/      request validation
  session/         session store, ordering, duplicates, gap timeout
  engine/          decision pipeline, ledger, explanations
  rules/           English rule parser and evaluator
  features/        keyword-table features, built-in facts, history index
  util/            time and JSON helpers
tests/             automated tests
scripts/           Night 0 replay script
problem_set/       problem statement, rule language and practice night
```

## AI models and coding assistants used

| Tool | Model | Used for |
| --- | --- | --- |
| Claude Code (Anthropic) | Claude Opus 5.5 | Reading the problem documents, planning the phases, initial project setup |
| Claude Code (Anthropic) | Claude Sonnet 5.5 | Writing the code and tests, debugging, documentation |

Commits made with the assistant carry a `Co-Authored-By` line.

**At runtime, rules are read by the parser described above.** If `GEMINI_API_KEY` is set and the parser cannot read part of a rule, the rule text is sent to Google Gemini (`gemini-flash-lite-latest`) when the ruleset arrives. The answer is validated, and if the call is slow or fails the parser's result is used. Payment decisions never call an AI model. Without the key the service calls no external API.
