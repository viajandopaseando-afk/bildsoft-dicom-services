/** DICOM Value Representations */
export type VR =
  | 'AE' | 'AS' | 'AT' | 'CS' | 'DA' | 'DS' | 'DT' | 'FL' | 'FD'
  | 'IS' | 'LO' | 'LT' | 'OB' | 'OD' | 'OF' | 'OL' | 'OW' | 'PN'
  | 'SH' | 'SL' | 'SQ' | 'SS' | 'ST' | 'TM' | 'UC' | 'UI' | 'UL'
  | 'UN' | 'UR' | 'US' | 'UT';

/** A single DICOM data element */
export interface DicomElement {
  tag: string;       // e.g. "00080060"
  vr: VR;
  value: string | number | Buffer | DicomDataset[] | null;
  keyword?: string;
}

/** A DICOM dataset (collection of elements) */
export type DicomDataset = Map<string, DicomElement>;

/** Parsed DICOM file representation */
export interface DicomFile {
  metaInformation: DicomDataset;
  dataset: DicomDataset;
  sopClassUID: string;
  sopInstanceUID: string;
  studyInstanceUID: string;
  seriesInstanceUID: string;
}

/** DICOM tag dictionary entry */
export interface TagEntry {
  keyword: string;
  vr: VR;
  name: string;
}

/** Well-known DICOM tags */
export const DICOM_TAGS: Record<string, TagEntry> = {
  '00020002': { keyword: 'MediaStorageSOPClassUID',    vr: 'UI', name: 'Media Storage SOP Class UID' },
  '00020003': { keyword: 'MediaStorageSOPInstanceUID', vr: 'UI', name: 'Media Storage SOP Instance UID' },
  '00020010': { keyword: 'TransferSyntaxUID',          vr: 'UI', name: 'Transfer Syntax UID' },
  '00080008': { keyword: 'ImageType',                  vr: 'CS', name: 'Image Type' },
  '00080016': { keyword: 'SOPClassUID',                vr: 'UI', name: 'SOP Class UID' },
  '00080018': { keyword: 'SOPInstanceUID',             vr: 'UI', name: 'SOP Instance UID' },
  '00080020': { keyword: 'StudyDate',                  vr: 'DA', name: 'Study Date' },
  '00080021': { keyword: 'SeriesDate',                 vr: 'DA', name: 'Series Date' },
  '00080023': { keyword: 'ContentDate',                vr: 'DA', name: 'Content Date' },
  '00080030': { keyword: 'StudyTime',                  vr: 'TM', name: 'Study Time' },
  '00080031': { keyword: 'SeriesTime',                 vr: 'TM', name: 'Series Time' },
  '00080033': { keyword: 'ContentTime',                vr: 'TM', name: 'Content Time' },
  '00080050': { keyword: 'AccessionNumber',            vr: 'SH', name: 'Accession Number' },
  '00080060': { keyword: 'Modality',                   vr: 'CS', name: 'Modality' },
  '00080070': { keyword: 'Manufacturer',               vr: 'LO', name: 'Manufacturer' },
  '00080090': { keyword: 'ReferringPhysicianName',     vr: 'PN', name: 'Referring Physician Name' },
  '00081030': { keyword: 'StudyDescription',           vr: 'LO', name: 'Study Description' },
  '0008103E': { keyword: 'SeriesDescription',          vr: 'LO', name: 'Series Description' },
  '00100010': { keyword: 'PatientName',                vr: 'PN', name: 'Patient Name' },
  '00100020': { keyword: 'PatientID',                  vr: 'LO', name: 'Patient ID' },
  '00100030': { keyword: 'PatientBirthDate',           vr: 'DA', name: 'Patient Birth Date' },
  '00100040': { keyword: 'PatientSex',                 vr: 'CS', name: 'Patient Sex' },
  '00180015': { keyword: 'BodyPartExamined',           vr: 'CS', name: 'Body Part Examined' },
  '00200010': { keyword: 'StudyID',                    vr: 'SH', name: 'Study ID' },
  '00200011': { keyword: 'SeriesNumber',               vr: 'IS', name: 'Series Number' },
  '00200013': { keyword: 'InstanceNumber',             vr: 'IS', name: 'Instance Number' },
  '0020000D': { keyword: 'StudyInstanceUID',           vr: 'UI', name: 'Study Instance UID' },
  '0020000E': { keyword: 'SeriesInstanceUID',          vr: 'UI', name: 'Series Instance UID' },
  '00280010': { keyword: 'Rows',                       vr: 'US', name: 'Rows' },
  '00280011': { keyword: 'Columns',                    vr: 'US', name: 'Columns' },
  '00280030': { keyword: 'PixelSpacing',               vr: 'DS', name: 'Pixel Spacing' },
  '00280100': { keyword: 'BitsAllocated',              vr: 'US', name: 'Bits Allocated' },
  '00280101': { keyword: 'BitsStored',                 vr: 'US', name: 'Bits Stored' },
  '00280103': { keyword: 'PixelRepresentation',        vr: 'US', name: 'Pixel Representation' },
  '7FE00010': { keyword: 'PixelData',                  vr: 'OW', name: 'Pixel Data' },
};

/** Transfer syntax UIDs */
export const TRANSFER_SYNTAX = {
  IMPLICIT_VR_LITTLE_ENDIAN:    '1.2.840.10008.1.2',
  EXPLICIT_VR_LITTLE_ENDIAN:    '1.2.840.10008.1.2.1',
  EXPLICIT_VR_BIG_ENDIAN:       '1.2.840.10008.1.2.2',
  JPEG_BASELINE:                '1.2.840.10008.1.2.4.50',
  JPEG_LOSSLESS:                '1.2.840.10008.1.2.4.70',
  JPEG_2000_LOSSLESS:           '1.2.840.10008.1.2.4.90',
  JPEG_2000:                    '1.2.840.10008.1.2.4.91',
};

/** SOP Class UIDs */
export const SOP_CLASSES = {
  CT_IMAGE:             '1.2.840.10008.5.1.4.1.1.2',
  MR_IMAGE:             '1.2.840.10008.5.1.4.1.1.4',
  CR_IMAGE:             '1.2.840.10008.5.1.4.1.1.1',
  DX_IMAGE:             '1.2.840.10008.5.1.4.1.1.1.1',
  US_IMAGE:             '1.2.840.10008.5.1.4.1.1.6.1',
  SECONDARY_CAPTURE:    '1.2.840.10008.5.1.4.1.1.7',
};
