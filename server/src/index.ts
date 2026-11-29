import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import cors from 'cors';
import express from 'express';

for (const envPath of [resolve(process.cwd(), '../.env'), resolve(process.cwd(), '.env')]) {
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath);
    break;
  }
}
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { analysisRateLimit } from './middleware/rateLimit';
import { askRouter } from './routes/ask.routes';
import { diffRouter } from './routes/diff.routes';
import { graphRouter } from './routes/graph.routes';
import { impactRouter } from './routes/impact.routes';
import { repositoryRouter } from './routes/repository.routes';

const app = express();
app.set('trust proxy', 1); // Render terminates TLS before the request reaches Express.

// Only the configured client origin may call the API. Set CLIENT_ORIGIN for deployment.
const clientOrigin = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
app.use(cors({ origin: clientOrigin.split(',').map((value) => value.trim()).filter(Boolean) }));

// Optional production guard; leave unset for local HTTP development.
if (process.env.REQUIRE_HTTPS === '1') {
  app.use((req, res, next) => {
    if (!req.secure) {
      res.status(403).json({ error: 'HTTPS_REQUIRED', message: 'Use HTTPS to access this API.' });
      return;
    }
    next();
  });
}

app.use(express.json({ limit: '32kb' }));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

app.use('/api/repositories', analysisRateLimit, repositoryRouter);
app.use('/api/analysis', graphRouter);
app.use('/api/analysis', askRouter);
app.use('/api/analysis', diffRouter);
app.use('/api/analysis/:id/impact', impactRouter);

app.use(notFoundHandler);
app.use(errorHandler);

const port = Number(process.env.PORT) || 4000;
app.listen(port, () => {
  console.log(`RepoVision API listening on http://localhost:${port}`);
});
