import express, { Request, Response, NextFunction } from 'express';
import { dicomwebRouter } from './dicomweb';
import { dicomStore } from '../storage';

export function createApp(): express.Application {
  const app = express();

  // ── Parse raw body for DICOM upload (STOW-RS)
  app.use((req: Request, res: Response, next: NextFunction) => {
    const contentType = req.headers['content-type'] ?? '';
    if (
      req.method === 'POST' &&
      (contentType.includes('multipart/related') ||
        contentType.includes('application/dicom') ||
        contentType.includes('application/octet-stream'))
    ) {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        req.body = Buffer.concat(chunks);
        next();
      });
      req.on('error', next);
    } else {
      express.json()(req, res, next);
    }
  });

  // ── DICOMweb routes (/wado)
  app.use('/wado', dicomwebRouter);

  // ── Health endpoint
  app.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'bildsoft-dicom-services',
      timestamp: new Date().toISOString(),
      totalInstances: dicomStore.totalInstances,
    });
  });

  // ── 404 handler
  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not found' });
  });

  // ── Error handler
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error(err);
    res.status(500).json({ error: err.message });
  });

  return app;
}
