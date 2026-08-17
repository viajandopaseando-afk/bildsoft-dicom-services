import { v4 as uuidv4 } from 'uuid';
import { DicomDataset, DicomElement, DicomFile, VR } from './types';

/**
 * Generates a DICOM-compliant UID rooted under a private root.
 * Format: 2.25.<uuid-as-integer>
 */
export function generateUID(): string {
  const hex = uuidv4().replace(/-/g, '');
  const bigint = BigInt('0x' + hex);
  return `2.25.${bigint.toString()}`;
}

/**
 * Creates a minimal DICOM dataset element.
 */
export function createElement(tag: string, vr: VR, value: DicomElement['value'], keyword?: string): DicomElement {
  return { tag, vr, value, keyword };
}

/**
 * Creates a minimal DicomFile object (for testing / synthetic instances).
 */
export function createSyntheticDicomFile(overrides: Partial<{
  sopClassUID: string;
  sopInstanceUID: string;
  studyInstanceUID: string;
  seriesInstanceUID: string;
  patientName: string;
  patientID: string;
  modality: string;
  studyDate: string;
  seriesNumber: string;
  instanceNumber: string;
}>): DicomFile {
  const sopClassUID      = overrides.sopClassUID      ?? '1.2.840.10008.5.1.4.1.1.7';
  const sopInstanceUID   = overrides.sopInstanceUID   ?? generateUID();
  const studyInstanceUID = overrides.studyInstanceUID ?? generateUID();
  const seriesInstanceUID = overrides.seriesInstanceUID ?? generateUID();

  const metaInformation: DicomDataset = new Map([
    ['00020002', { tag: '00020002', vr: 'UI', value: sopClassUID,    keyword: 'MediaStorageSOPClassUID' }],
    ['00020003', { tag: '00020003', vr: 'UI', value: sopInstanceUID, keyword: 'MediaStorageSOPInstanceUID' }],
    ['00020010', { tag: '00020010', vr: 'UI', value: '1.2.840.10008.1.2.1', keyword: 'TransferSyntaxUID' }],
  ]);

  const dataset: DicomDataset = new Map([
    ['00080016', { tag: '00080016', vr: 'UI', value: sopClassUID,       keyword: 'SOPClassUID' }],
    ['00080018', { tag: '00080018', vr: 'UI', value: sopInstanceUID,    keyword: 'SOPInstanceUID' }],
    ['00080060', { tag: '00080060', vr: 'CS', value: overrides.modality ?? 'OT', keyword: 'Modality' }],
    ['00100010', { tag: '00100010', vr: 'PN', value: overrides.patientName ?? 'Anonymous^Patient', keyword: 'PatientName' }],
    ['00100020', { tag: '00100020', vr: 'LO', value: overrides.patientID  ?? 'UNKNOWN',             keyword: 'PatientID' }],
    ['00200011', { tag: '00200011', vr: 'IS', value: overrides.seriesNumber   ?? '1',    keyword: 'SeriesNumber' }],
    ['00200013', { tag: '00200013', vr: 'IS', value: overrides.instanceNumber ?? '1',    keyword: 'InstanceNumber' }],
    ['0020000D', { tag: '0020000D', vr: 'UI', value: studyInstanceUID,  keyword: 'StudyInstanceUID' }],
    ['0020000E', { tag: '0020000E', vr: 'UI', value: seriesInstanceUID, keyword: 'SeriesInstanceUID' }],
  ]);

  if (overrides.studyDate) {
    dataset.set('00080020', { tag: '00080020', vr: 'DA', value: overrides.studyDate, keyword: 'StudyDate' });
  }

  return { metaInformation, dataset, sopClassUID, sopInstanceUID, studyInstanceUID, seriesInstanceUID };
}

/**
 * Extracts a string tag value from a DicomFile dataset.
 */
export function getTagValue(dicomFile: DicomFile, tag: string): string {
  const el = dicomFile.dataset.get(tag) ?? dicomFile.metaInformation.get(tag);
  if (!el || el.value === null) return '';
  if (typeof el.value === 'string') return el.value;
  if (typeof el.value === 'number') return String(el.value);
  return '';
}
