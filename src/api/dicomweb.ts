import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { parseDicomBuffer, datasetToJson } from '../dicom';
import { dicomStore } from '../storage';

export const dicomwebRouter = Router();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 500 * 1024 * 1024 } });

// ─── STOW-RS ──────────────────────────────────────────────────────────────────

/**
 * STOW-RS: Store instances.
 * POST /studies
 * POST /studies/{studyInstanceUID}
 *
 * Accepts multipart/related; type="application/dicom"
 * Also accepts application/octet-stream for single instance upload.
 */
function stowHandler(req: Request, res: Response): void {
  const contentType = req.headers['content-type'] ?? '';
  const instances: Buffer[] = [];

  if (contentType.includes('multipart/related')) {
    // Extract boundary
    const boundaryMatch = contentType.match(/boundary=([^;]+)/i);
    if (!boundaryMatch) {
      res.status(400).json({ error: 'Missing multipart boundary' });
      return;
    }
    const boundary = boundaryMatch[1].trim().replace(/^"(.*)"$/, '$1');
    const parts = splitMultipart(req.body as Buffer, boundary);
    for (const part of parts) {
      if (part.body.length > 0) instances.push(part.body);
    }
  } else if (contentType.includes('application/dicom') || contentType.includes('application/octet-stream')) {
    instances.push(req.body as Buffer);
  } else {
    res.status(415).json({ error: `Unsupported Content-Type: ${contentType}` });
    return;
  }

  if (instances.length === 0) {
    res.status(400).json({ error: 'No DICOM instances found in request body' });
    return;
  }

  const successRefs: object[] = [];
  const failureRefs: object[] = [];

  for (const buf of instances) {
    try {
      const dicomFile = parseDicomBuffer(buf);
      dicomStore.storeInstance(dicomFile, buf);
      successRefs.push({
        '00081190': { vr: 'UR', Value: [`/studies/${dicomFile.studyInstanceUID}/series/${dicomFile.seriesInstanceUID}/instances/${dicomFile.sopInstanceUID}`] },
        '00081150': { vr: 'UI', Value: [dicomFile.sopClassUID] },
        '00081155': { vr: 'UI', Value: [dicomFile.sopInstanceUID] },
      });
    } catch (err) {
      failureRefs.push({
        '00081197': { vr: 'US', Value: [272] }, // Processing failure
        '00080119': { vr: 'UC', Value: [(err as Error).message] },
      });
    }
  }

  const status = failureRefs.length === 0 ? 200 : successRefs.length === 0 ? 409 : 202;

  res.status(status).json({
    '00081190': { vr: 'UR', Value: [req.baseUrl + req.path] },
    '00081198': { vr: 'SQ', Value: failureRefs },
    '00081199': { vr: 'SQ', Value: successRefs },
  });
}

dicomwebRouter.post('/studies', (req: Request, res: Response, next: NextFunction) => {
  express_rawBody(req, res, next, stowHandler);
});

dicomwebRouter.post('/studies/:studyInstanceUID', (req: Request, res: Response, next: NextFunction) => {
  express_rawBody(req, res, next, stowHandler);
});

// ─── QIDO-RS ──────────────────────────────────────────────────────────────────

/**
 * QIDO-RS: Query for studies.
 * GET /studies
 */
dicomwebRouter.get('/studies', (req: Request, res: Response) => {
  const { PatientName, PatientID, StudyDate, StudyInstanceUID, AccessionNumber, Modality } = req.query as Record<string, string>;

  const studies = dicomStore.queryStudies({
    patientName:     PatientName,
    patientID:       PatientID,
    studyDate:       StudyDate,
    studyInstanceUID: StudyInstanceUID,
    accessionNumber: AccessionNumber,
    modality:        Modality,
  });

  const results = studies.map((s) => ({
    '0020000D': { vr: 'UI', Value: [s.studyInstanceUID] },
    '00100010': { vr: 'PN', Value: [{ Alphabetic: s.patientName }] },
    '00100020': { vr: 'LO', Value: [s.patientID] },
    '00080020': { vr: 'DA', Value: [s.studyDate] },
    '00081030': { vr: 'LO', Value: [s.studyDescription] },
    '00080050': { vr: 'SH', Value: [s.accessionNumber] },
    '00080061': { vr: 'CS', Value: s.modalities },
    '00201206': { vr: 'IS', Value: [String(s.numberOfSeries)] },
    '00201208': { vr: 'IS', Value: [String(s.numberOfInstances)] },
  }));

  res.status(200).json(results);
});

/**
 * QIDO-RS: Query for series within a study.
 * GET /studies/{studyInstanceUID}/series
 */
dicomwebRouter.get('/studies/:studyInstanceUID/series', (req: Request, res: Response) => {
  const { studyInstanceUID } = req.params;
  const { Modality, SeriesInstanceUID } = req.query as Record<string, string>;

  const series = dicomStore.querySeriesForStudy(studyInstanceUID, {
    modality: Modality,
    seriesInstanceUID: SeriesInstanceUID,
  });

  const results = series.map((s) => ({
    '0020000D': { vr: 'UI', Value: [s.studyInstanceUID] },
    '0020000E': { vr: 'UI', Value: [s.seriesInstanceUID] },
    '00080060': { vr: 'CS', Value: [s.modality] },
    '0008103E': { vr: 'LO', Value: [s.seriesDescription] },
    '00200011': { vr: 'IS', Value: [s.seriesNumber] },
    '00201209': { vr: 'IS', Value: [String(s.numberOfInstances)] },
  }));

  res.status(200).json(results);
});

/**
 * QIDO-RS: Query for instances within a series.
 * GET /studies/{studyInstanceUID}/series/{seriesInstanceUID}/instances
 */
dicomwebRouter.get('/studies/:studyInstanceUID/series/:seriesInstanceUID/instances', (req: Request, res: Response) => {
  const { studyInstanceUID, seriesInstanceUID } = req.params;

  const instances = dicomStore.queryInstancesForSeries(studyInstanceUID, seriesInstanceUID);

  const results = instances.map((i) => ({
    '0020000D': { vr: 'UI', Value: [i.studyInstanceUID] },
    '0020000E': { vr: 'UI', Value: [i.seriesInstanceUID] },
    '00080016': { vr: 'UI', Value: [i.sopClassUID] },
    '00080018': { vr: 'UI', Value: [i.sopInstanceUID] },
    '00200013': { vr: 'IS', Value: [i.instanceNumber] },
  }));

  res.status(200).json(results);
});

// ─── WADO-RS ──────────────────────────────────────────────────────────────────

/**
 * WADO-RS: Retrieve study instances.
 * GET /studies/{studyInstanceUID}
 */
dicomwebRouter.get('/studies/:studyInstanceUID', (req: Request, res: Response) => {
  const { studyInstanceUID } = req.params;
  const accept = req.headers['accept'] ?? '';

  const instances = dicomStore.getStudyInstances(studyInstanceUID);
  if (instances.length === 0) {
    res.status(404).json({ error: `Study ${studyInstanceUID} not found` });
    return;
  }

  if (accept.includes('application/dicom+json')) {
    const payload = instances.map(({ dicomFile }) =>
      datasetToJson(dicomFile.dataset)
    );
    res.status(200).json(payload);
    return;
  }

  // Return multipart/related with DICOM bytes
  sendMultipartDicom(res, instances.map((i) => i.rawBytes));
});

/**
 * WADO-RS: Retrieve series instances.
 * GET /studies/{studyInstanceUID}/series/{seriesInstanceUID}
 */
dicomwebRouter.get('/studies/:studyInstanceUID/series/:seriesInstanceUID', (req: Request, res: Response) => {
  const { studyInstanceUID, seriesInstanceUID } = req.params;
  const accept = req.headers['accept'] ?? '';

  const instances = dicomStore.getSeriesInstances(studyInstanceUID, seriesInstanceUID);
  if (instances.length === 0) {
    res.status(404).json({ error: `Series ${seriesInstanceUID} not found` });
    return;
  }

  if (accept.includes('application/dicom+json')) {
    const payload = instances.map(({ dicomFile }) =>
      datasetToJson(dicomFile.dataset)
    );
    res.status(200).json(payload);
    return;
  }

  sendMultipartDicom(res, instances.map((i) => i.rawBytes));
});

/**
 * WADO-RS: Retrieve a single instance.
 * GET /studies/{studyInstanceUID}/series/{seriesInstanceUID}/instances/{sopInstanceUID}
 */
dicomwebRouter.get('/studies/:studyInstanceUID/series/:seriesInstanceUID/instances/:sopInstanceUID', (req: Request, res: Response) => {
  const { studyInstanceUID, seriesInstanceUID, sopInstanceUID } = req.params;
  const accept = req.headers['accept'] ?? '';

  const stored = dicomStore.getInstance(studyInstanceUID, seriesInstanceUID, sopInstanceUID);
  if (!stored) {
    res.status(404).json({ error: `Instance ${sopInstanceUID} not found` });
    return;
  }

  if (accept.includes('application/dicom+json')) {
    res.status(200).json(datasetToJson(stored.dicomFile.dataset));
    return;
  }

  if (accept.includes('application/dicom')) {
    res.status(200)
      .set('Content-Type', 'application/dicom')
      .send(stored.rawBytes);
    return;
  }

  // Default: return raw DICOM bytes
  res.status(200)
    .set('Content-Type', 'application/dicom')
    .send(stored.rawBytes);
});

/**
 * WADO-RS: Retrieve instance metadata (JSON).
 * GET /studies/{studyInstanceUID}/series/{seriesInstanceUID}/instances/{sopInstanceUID}/metadata
 */
dicomwebRouter.get('/studies/:studyInstanceUID/series/:seriesInstanceUID/instances/:sopInstanceUID/metadata', (req: Request, res: Response) => {
  const { studyInstanceUID, seriesInstanceUID, sopInstanceUID } = req.params;

  const stored = dicomStore.getInstance(studyInstanceUID, seriesInstanceUID, sopInstanceUID);
  if (!stored) {
    res.status(404).json({ error: `Instance ${sopInstanceUID} not found` });
    return;
  }

  res.status(200)
    .set('Content-Type', 'application/dicom+json')
    .json([datasetToJson(stored.dicomFile.dataset)]);
});

/**
 * DELETE an instance.
 * DELETE /studies/{studyInstanceUID}/series/{seriesInstanceUID}/instances/{sopInstanceUID}
 */
dicomwebRouter.delete('/studies/:studyInstanceUID/series/:seriesInstanceUID/instances/:sopInstanceUID', (req: Request, res: Response) => {
  const { studyInstanceUID, seriesInstanceUID, sopInstanceUID } = req.params;
  const deleted = dicomStore.deleteInstance(studyInstanceUID, seriesInstanceUID, sopInstanceUID);
  if (!deleted) {
    res.status(404).json({ error: `Instance ${sopInstanceUID} not found` });
    return;
  }
  res.status(204).send();
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

const BOUNDARY = 'bildsoft_dicom_boundary_424242';

function sendMultipartDicom(res: Response, bufs: Buffer[]): void {
  const parts: Buffer[] = [];
  for (const buf of bufs) {
    parts.push(Buffer.from(
      `--${BOUNDARY}\r\nContent-Type: application/dicom\r\nContent-Length: ${buf.length}\r\n\r\n`
    ));
    parts.push(buf);
    parts.push(Buffer.from('\r\n'));
  }
  parts.push(Buffer.from(`--${BOUNDARY}--\r\n`));

  res.status(200)
    .set('Content-Type', `multipart/related; type="application/dicom"; boundary=${BOUNDARY}`)
    .send(Buffer.concat(parts));
}

interface MultipartPart {
  headers: Record<string, string>;
  body: Buffer;
}

function splitMultipart(body: Buffer, boundary: string): MultipartPart[] {
  const delimiter = Buffer.from(`--${boundary}`);
  const parts: MultipartPart[] = [];
  let pos = 0;

  while (pos < body.length) {
    const start = indexOfBuffer(body, delimiter, pos);
    if (start === -1) break;
    pos = start + delimiter.length;

    // skip CRLF after boundary
    if (pos < body.length && body[pos] === 0x0D) pos++;
    if (pos < body.length && body[pos] === 0x0A) pos++;

    // Check for end boundary
    if (pos + 1 < body.length && body[pos] === 0x2D && body[pos + 1] === 0x2D) break;

    // Parse headers until double CRLF
    const headerEnd = indexOfBuffer(body, Buffer.from('\r\n\r\n'), pos);
    if (headerEnd === -1) break;

    const headerStr = body.slice(pos, headerEnd).toString('ascii');
    const headers: Record<string, string> = {};
    for (const line of headerStr.split('\r\n')) {
      const colon = line.indexOf(':');
      if (colon !== -1) {
        headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
      }
    }

    pos = headerEnd + 4; // skip \r\n\r\n

    // Find next boundary to delimit body
    const nextBoundary = indexOfBuffer(body, delimiter, pos);
    const bodyEnd = nextBoundary === -1 ? body.length : nextBoundary - 2; // strip trailing \r\n
    parts.push({ headers, body: body.slice(pos, bodyEnd) });
    pos = nextBoundary === -1 ? body.length : nextBoundary;
  }

  return parts;
}

function indexOfBuffer(haystack: Buffer, needle: Buffer, start = 0): number {
  for (let i = start; i <= haystack.length - needle.length; i++) {
    if (haystack.slice(i, i + needle.length).equals(needle)) return i;
  }
  return -1;
}

/**
 * Middleware helper to parse raw body for STOW-RS.
 */
function express_rawBody(
  req: Request,
  res: Response,
  next: NextFunction,
  handler: (req: Request, res: Response) => void,
): void {
  if (Buffer.isBuffer(req.body)) {
    handler(req, res);
  } else {
    next();
  }
}
