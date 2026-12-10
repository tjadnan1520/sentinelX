# Night Watch

Real-time fraud rule engine for the RUET CSE Fest 2K27 AI Hackathon (Mission 01).
Node.js + Express, state in memory, no external services.

## API

| Method | Path      | Purpose                          |
| ------ | --------- | -------------------------------- |
| GET    | `/health` | `{"status":"ok"}`                |
| POST   | `/decide` | one event in, one decision out   |

## Run

```
npm install
npm start                       # PORT env var, default 3000
npm test
npm run night0                  # replay the practice night against localhost:3000
npm run night0 -- https://host  # ... or against a deployed service
```

## How it works

```
POST /decide
  -> validation      src/validation   field checks, 400 errors
  -> session         src/session      seq ordering, duplicates, gap timeout
  -> night           src/engine       decision pipeline, balances, holds, freezes
       -> rules      src/rules        English text -> condition tree -> evaluation
       -> features   src/features     keyword-table features over the night's history
```

### Reading the rules

Rules are compiled once, when a ruleset arrives, by a deterministic parser:

1. `outcome.js` pulls out decision, reason, freeze and stop.
2. `phrases.js` turns comparisons, value lists and time windows into tokens, so
   every remaining "and" / "or" is a real logical connector.
3. `structure.js` builds the all / any / not tree.
4. `leaf.js` maps each phrase to a keyword. Anything the keyword table does not
   define becomes a missing fact.

When several non-stop rules match, the most severe decision wins
(DECLINE > HOLD > APPROVE) and reasons are listed in evaluation order.

## Deploy

Run **one instance** that does not sleep: all state lives in process memory, so
a restart or a second replica loses or splits the nights.

```
docker build -t night-watch .
docker run -p 3000:3000 night-watch
```
