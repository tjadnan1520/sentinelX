# Night Watch

Real-time fraud rule engine for the RUET CSE Fest 2K27 AI Hackathon (Mission 01).

- `GET /health` -> `{"status":"ok"}`
- `POST /decide` -> one event in, one decision out

## Run

```
npm install
npm start          # PORT env var, default 3000
npm test
npm run night0     # replay problem_set/Night_Watch_Night_0.json against a running server
```
