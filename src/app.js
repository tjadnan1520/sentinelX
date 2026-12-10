import express from 'express';
import { ApiError, validateEvent } from './validation/validate.js';
import { submitEvent } from './session/store.js';
import { prepareRules } from './rules/llm.js';

const app = express();
app.disable('x-powered-by');
app.disable('etag');

app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok' });
});

// Read the body as text so we control the MALFORMED_JSON answer ourselves.
app.use(express.text({ type: () => true, limit: '2mb' }));

function parseBody(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    throw new ApiError(400, 'MALFORMED_JSON');
  }
}

app.post('/decide', async (req, res, next) => {
  try {
    const event = validateEvent(parseBody(req.body));
    await prepareRules(event);
    const { status, body } = await submitEvent(event);
    res.status(status).json(body);
  } catch (err) {
    next(err);
  }
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof ApiError) {
    return res.status(err.status).json({ error: err.code });
  }
  // body-parser failures (bad charset, too large, aborted)
  if (err.type) return res.status(400).json({ error: 'MALFORMED_JSON' });

  console.error(err);
  return res.status(500).json({ error: 'INTERNAL_ERROR' });
});

export default app;
