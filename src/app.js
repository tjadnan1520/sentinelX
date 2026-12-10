import express from 'express';

const app = express();
app.disable('x-powered-by');
app.disable('etag');

app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok' });
});

export default app;
