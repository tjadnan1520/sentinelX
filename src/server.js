import app from './app.js';

const PORT = Number(process.env.PORT) || 3000;

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`Night Watch listening on port ${PORT}`);
});

// Keep idle connections open longer than any proxy in front of us.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
