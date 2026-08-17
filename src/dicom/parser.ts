import { DicomDataset, DicomElement, DicomFile, DICOM_TAGS, VR } from './types';

const DICOM_PREAMBLE_LENGTH = 128;
const DICOM_MAGIC = Buffer.from('DICM');

/**
 * Reads a DICOM tag from a buffer at a given offset.
 * Returns the tag as an uppercase 8-character hex string, e.g. "00080016".
 */
function readTag(buf: Buffer, offset: number, littleEndian: boolean): string {
  let group: number;
  let element: number;
  if (littleEndian) {
    group = buf.readUInt16LE(offset);
    element = buf.readUInt16LE(offset + 2);
  } else {
    group = buf.readUInt16BE(offset);
    element = buf.readUInt16BE(offset + 2);
  }
  return (
    group.toString(16).padStart(4, '0') +
    element.toString(16).padStart(4, '0')
  ).toUpperCase();
}

/**
 * Determines whether a VR is an "explicit long" VR (uses 4-byte length).
 */
function isLongVR(vr: string): boolean {
  return ['OB', 'OD', 'OF', 'OL', 'OW', 'SQ', 'UC', 'UN', 'UR', 'UT'].includes(vr);
}

/**
 * Parses DICOM elements from a buffer.
 * @param buf - The buffer to parse.
 * @param offset - Starting offset.
 * @param length - Number of bytes to parse (Infinity for end-of-buffer).
 * @param explicitVR - Whether to use Explicit VR encoding.
 * @param littleEndian - Whether byte order is little-endian.
 */
function parseElements(
  buf: Buffer,
  offset: number,
  length: number,
  explicitVR: boolean,
  littleEndian: boolean,
): DicomDataset {
  const dataset: DicomDataset = new Map();
  const end = length === Infinity ? buf.length : Math.min(offset + length, buf.length);

  while (offset < end - 3) {
    const tag = readTag(buf, offset, littleEndian);
    offset += 4;

    // Sequence delimiter or item delimiter — stop parsing this level
    if (tag === 'FFFEE0DD' || tag === 'FFFEE00D') {
      offset += 4; // skip length field
      break;
    }

    let vr: VR;
    let valueLength: number;

    if (explicitVR) {
      vr = buf.toString('ascii', offset, offset + 2) as VR;
      offset += 2;

      if (isLongVR(vr)) {
        offset += 2; // reserved bytes
        valueLength = littleEndian
          ? buf.readUInt32LE(offset)
          : buf.readUInt32BE(offset);
        offset += 4;
      } else {
        valueLength = littleEndian
          ? buf.readUInt16LE(offset)
          : buf.readUInt16BE(offset);
        offset += 2;
      }
    } else {
      // Implicit VR: look up from tag dictionary, default to UN
      const tagEntry = DICOM_TAGS[tag];
      vr = tagEntry ? tagEntry.vr : 'UN';
      valueLength = littleEndian
        ? buf.readUInt32LE(offset)
        : buf.readUInt32BE(offset);
      offset += 4;
    }

    // Undefined length (sequence or item)
    const undefinedLength = valueLength === 0xFFFFFFFF;
    let value: DicomElement['value'];

    if (vr === 'SQ') {
      // Parse sequence items
      const items: DicomDataset[] = [];
      const seqEnd = undefinedLength ? buf.length : offset + valueLength;
      let seqOffset = offset;

      while (seqOffset < seqEnd - 3) {
        const itemTag = readTag(buf, seqOffset, littleEndian);
        seqOffset += 4;
        const itemLen = littleEndian
          ? buf.readUInt32LE(seqOffset)
          : buf.readUInt32BE(seqOffset);
        seqOffset += 4;

        if (itemTag === 'FFFEE0DD') break; // sequence delimiter

        const itemUndefined = itemLen === 0xFFFFFFFF;
        const itemEnd = itemUndefined ? seqEnd : seqOffset + itemLen;
        const item = parseElements(buf, seqOffset, itemUndefined ? Infinity : itemLen, explicitVR, littleEndian);
        items.push(item);
        seqOffset = itemEnd;
      }
      value = items;
      if (!undefinedLength) offset += valueLength;
      else offset = seqOffset;
    } else if (vr === 'OB' || vr === 'OW' || vr === 'UN' || vr === 'OD' || vr === 'OF' || vr === 'OL') {
      // Binary data — store as Buffer slice
      if (undefinedLength) {
        value = null;
        // skip until item delimiter
        while (offset < buf.length - 7) {
          const t = readTag(buf, offset, littleEndian);
          offset += 4;
          const l = buf.readUInt32LE(offset);
          offset += 4;
          if (t === 'FFFEE0DD') break;
          if (t !== 'FFFEE000') offset += l; // item tag
        }
      } else {
        value = buf.slice(offset, offset + valueLength);
        offset += valueLength;
      }
    } else {
      const raw = buf.toString('utf8', offset, offset + valueLength).replace(/\0+$/, '').trim();
      value = raw;
      offset += valueLength;
    }

    const tagEntry = DICOM_TAGS[tag];
    dataset.set(tag, {
      tag,
      vr,
      value,
      keyword: tagEntry?.keyword,
    });
  }

  return dataset;
}

/**
 * Gets a string value from a DICOM dataset by tag.
 */
function getStringValue(dataset: DicomDataset, tag: string): string {
  const el = dataset.get(tag);
  if (!el || el.value === null) return '';
  if (typeof el.value === 'string') return el.value;
  if (typeof el.value === 'number') return String(el.value);
  return '';
}

/**
 * Parses a DICOM file buffer into a structured DicomFile object.
 * Supports both DICOM Part 10 (with preamble) and raw datasets.
 * @throws Error if the buffer is not a valid DICOM file.
 */
export function parseDicomBuffer(buf: Buffer): DicomFile {
  let explicitVR = true;
  let littleEndian = true;
  let metaInformation: DicomDataset = new Map();
  let datasetOffset = 0;

  // Check for DICOM preamble + magic "DICM"
  if (buf.length > DICOM_PREAMBLE_LENGTH + 4 && buf.slice(DICOM_PREAMBLE_LENGTH, DICOM_PREAMBLE_LENGTH + 4).equals(DICOM_MAGIC)) {
    // Parse File Meta Information (Group 0002, always Explicit VR Little Endian)
    const metaOffset = DICOM_PREAMBLE_LENGTH + 4;

    // Read File Meta Information Group Length (0002,0000)
    // tag: 00020000, VR: UL, length: 4
    let fmiLength = 0;
    if (buf.readUInt16LE(metaOffset) === 0x0002 && buf.readUInt16LE(metaOffset + 2) === 0x0000) {
      fmiLength = buf.readUInt32LE(metaOffset + 12); // skip tag(4) + VR(2) + reserved(2) + len(4) = 12... actually 4+2+4=10 for short VR
      // For UL (short VR): tag(4) + VR(2) + len(2) + value(4) = 12
      const vrStr = buf.toString('ascii', metaOffset + 4, metaOffset + 6);
      if (vrStr === 'UL') {
        fmiLength = buf.readUInt32LE(metaOffset + 8);
        metaInformation = parseElements(buf, metaOffset, 12 + fmiLength, true, true);
        datasetOffset = metaOffset + 12 + fmiLength;
      } else {
        // Fallback: scan group 0002 elements only
        metaInformation = parseElements(buf, metaOffset, buf.length - metaOffset, true, true);
        datasetOffset = metaOffset;
        // find first non-0002 element
        for (const [tag] of metaInformation) {
          if (!tag.startsWith('0002')) {
            datasetOffset = metaOffset; // will be skipped naturally
            break;
          }
        }
      }
    }

    // Determine Transfer Syntax
    const tsSyntaxEl = metaInformation.get('00020010');
    const tsUID = tsSyntaxEl && typeof tsSyntaxEl.value === 'string' ? tsSyntaxEl.value : '1.2.840.10008.1.2.1';

    if (tsUID === '1.2.840.10008.1.2') {
      explicitVR = false;
      littleEndian = true;
    } else if (tsUID === '1.2.840.10008.1.2.2') {
      explicitVR = true;
      littleEndian = false;
    } else {
      explicitVR = true;
      littleEndian = true;
    }
  } else {
    // Raw dataset — try implicit VR little endian
    explicitVR = false;
    littleEndian = true;
  }

  const dataset = parseElements(buf, datasetOffset, Infinity, explicitVR, littleEndian);

  const sopClassUID      = getStringValue(dataset, '00080016');
  const sopInstanceUID   = getStringValue(dataset, '00080018');
  const studyInstanceUID = getStringValue(dataset, '0020000D');
  const seriesInstanceUID = getStringValue(dataset, '0020000E');

  if (!sopInstanceUID) {
    throw new Error('Missing SOPInstanceUID (0008,0018) in DICOM file');
  }
  if (!studyInstanceUID) {
    throw new Error('Missing StudyInstanceUID (0020,000D) in DICOM file');
  }
  if (!seriesInstanceUID) {
    throw new Error('Missing SeriesInstanceUID (0020,000E) in DICOM file');
  }

  return {
    metaInformation,
    dataset,
    sopClassUID,
    sopInstanceUID,
    studyInstanceUID,
    seriesInstanceUID,
  };
}

/**
 * Converts a DicomDataset to a plain JSON-serialisable object (DICOM JSON model).
 * Per DICOMweb PS3.18 Section F.2.
 */
export function datasetToJson(dataset: DicomDataset): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const [tag, el] of dataset) {
    const formattedTag = tag.slice(0, 4) + tag.slice(4); // already 8 chars
    const entry: Record<string, unknown> = { vr: el.vr };

    if (el.value === null) {
      // no Value key
    } else if (Array.isArray(el.value)) {
      // Sequence
      entry['Value'] = el.value.map(datasetToJson);
    } else if (Buffer.isBuffer(el.value)) {
      // Inline binary — base64
      entry['InlineBinary'] = (el.value as Buffer).toString('base64');
    } else {
      entry['Value'] = [el.value];
    }

    result[formattedTag] = entry;
  }

  return result;
}
