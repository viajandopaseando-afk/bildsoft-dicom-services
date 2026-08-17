import { createApp } from './api';

const PORT = parseInt(process.env.PORT ?? '8080', 10);

const app = createApp();

app.listen(PORT, () => {
  console.log(`bildsoft-dicom-services listening on port ${PORT}`);
  console.log(`DICOMweb base URL: http://localhost:${PORT}/wado`);
  console.log(`Health check:      http://localhost:${PORT}/health`);
});
