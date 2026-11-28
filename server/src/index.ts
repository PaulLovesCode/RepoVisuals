import cors from 'cors';
import express from 'express';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { graphRouter } from './routes/graph.routes';
import { impactRouter } from './routes/impact.routes';
import { repositoryRouter } from './routes/repository.routes';

const app = express();

app.use(cors());
app.use(express.json({ limit: '32kb' }));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

app.use('/api/repositories', repositoryRouter);
app.use('/api/analysis', graphRouter);
app.use('/api/analysis/:id/impact', impactRouter);

app.use(notFoundHandler);
app.use(errorHandler);

const port = Number(process.env.PORT) || 4000;
app.listen(port, () => {
  console.log(`RepoVision API listening on http://localhost:${port}`);
});
