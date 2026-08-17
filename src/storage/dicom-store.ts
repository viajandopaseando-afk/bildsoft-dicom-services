import { DicomFile, DicomDataset } from '../dicom/types';
import { datasetToJson, getTagValue } from '../dicom';

/** Stored DICOM instance with raw bytes */
export interface StoredInstance {
  dicomFile: DicomFile;
  rawBytes: Buffer;
  storedAt: Date;
}

/** Summary of a DICOM study */
export interface StudySummary {
  studyInstanceUID: string;
  patientName: string;
  patientID: string;
  studyDate: string;
  studyDescription: string;
  accessionNumber: string;
  modalities: string[];
  numberOfSeries: number;
  numberOfInstances: number;
}

/** Summary of a DICOM series */
export interface SeriesSummary {
  seriesInstanceUID: string;
  studyInstanceUID: string;
  modality: string;
  seriesDescription: string;
  seriesNumber: string;
  numberOfInstances: number;
}

/** Summary of a DICOM instance */
export interface InstanceSummary {
  sopInstanceUID: string;
  sopClassUID: string;
  seriesInstanceUID: string;
  studyInstanceUID: string;
  instanceNumber: string;
}

/**
 * In-memory DICOM storage service.
 * Organises instances in a Study → Series → Instance hierarchy.
 */
export class DicomStore {
  /** Map: studyInstanceUID → seriesInstanceUID → sopInstanceUID → StoredInstance */
  private readonly store: Map<string, Map<string, Map<string, StoredInstance>>> = new Map();

  /**
   * Stores a DICOM instance.
   * @returns 'created' if new, 'updated' if replaced.
   */
  storeInstance(dicomFile: DicomFile, rawBytes: Buffer): 'created' | 'updated' {
    const { studyInstanceUID, seriesInstanceUID, sopInstanceUID } = dicomFile;

    if (!this.store.has(studyInstanceUID)) {
      this.store.set(studyInstanceUID, new Map());
    }
    const study = this.store.get(studyInstanceUID)!;

    if (!study.has(seriesInstanceUID)) {
      study.set(seriesInstanceUID, new Map());
    }
    const series = study.get(seriesInstanceUID)!;

    const isNew = !series.has(sopInstanceUID);
    series.set(sopInstanceUID, { dicomFile, rawBytes, storedAt: new Date() });

    return isNew ? 'created' : 'updated';
  }

  /**
   * Retrieves a specific instance.
   */
  getInstance(studyInstanceUID: string, seriesInstanceUID: string, sopInstanceUID: string): StoredInstance | undefined {
    return this.store.get(studyInstanceUID)?.get(seriesInstanceUID)?.get(sopInstanceUID);
  }

  /**
   * Retrieves all instances for a series.
   */
  getSeriesInstances(studyInstanceUID: string, seriesInstanceUID: string): StoredInstance[] {
    const series = this.store.get(studyInstanceUID)?.get(seriesInstanceUID);
    if (!series) return [];
    return Array.from(series.values());
  }

  /**
   * Retrieves all instances for a study.
   */
  getStudyInstances(studyInstanceUID: string): StoredInstance[] {
    const study = this.store.get(studyInstanceUID);
    if (!study) return [];
    const instances: StoredInstance[] = [];
    for (const series of study.values()) {
      for (const instance of series.values()) {
        instances.push(instance);
      }
    }
    return instances;
  }

  /**
   * Deletes a specific instance.
   */
  deleteInstance(studyInstanceUID: string, seriesInstanceUID: string, sopInstanceUID: string): boolean {
    const series = this.store.get(studyInstanceUID)?.get(seriesInstanceUID);
    if (!series || !series.has(sopInstanceUID)) return false;
    series.delete(sopInstanceUID);
    if (series.size === 0) {
      this.store.get(studyInstanceUID)!.delete(seriesInstanceUID);
    }
    if (this.store.get(studyInstanceUID)?.size === 0) {
      this.store.delete(studyInstanceUID);
    }
    return true;
  }

  /**
   * Lists all studies, optionally filtered by query parameters.
   */
  queryStudies(filters: {
    patientName?: string;
    patientID?: string;
    studyDate?: string;
    studyInstanceUID?: string;
    accessionNumber?: string;
    modality?: string;
  } = {}): StudySummary[] {
    const results: StudySummary[] = [];

    for (const [studyUID, seriesMap] of this.store) {
      // Collect modalities and instance counts
      const modalities = new Set<string>();
      let instanceCount = 0;

      // Get metadata from the first available instance
      let firstInstance: StoredInstance | null = null;
      for (const series of seriesMap.values()) {
        for (const instance of series.values()) {
          instanceCount++;
          const mod = getTagValue(instance.dicomFile, '00080060');
          if (mod) modalities.add(mod);
          if (!firstInstance) firstInstance = instance;
        }
      }

      if (!firstInstance) continue;

      const patientName     = getTagValue(firstInstance.dicomFile, '00100010');
      const patientID       = getTagValue(firstInstance.dicomFile, '00100020');
      const studyDate       = getTagValue(firstInstance.dicomFile, '00080020');
      const studyDescription = getTagValue(firstInstance.dicomFile, '00081030');
      const accessionNumber = getTagValue(firstInstance.dicomFile, '00080050');

      // Apply filters
      if (filters.studyInstanceUID && studyUID !== filters.studyInstanceUID) continue;
      if (filters.patientID && !patientID.toLowerCase().includes(filters.patientID.toLowerCase())) continue;
      if (filters.patientName && !patientName.toLowerCase().includes(filters.patientName.toLowerCase())) continue;
      if (filters.studyDate && studyDate !== filters.studyDate) continue;
      if (filters.accessionNumber && accessionNumber !== filters.accessionNumber) continue;
      if (filters.modality && !modalities.has(filters.modality)) continue;

      results.push({
        studyInstanceUID: studyUID,
        patientName,
        patientID,
        studyDate,
        studyDescription,
        accessionNumber,
        modalities: Array.from(modalities),
        numberOfSeries: seriesMap.size,
        numberOfInstances: instanceCount,
      });
    }

    return results;
  }

  /**
   * Lists all series for a study.
   */
  querySeriesForStudy(studyInstanceUID: string, filters: {
    modality?: string;
    seriesInstanceUID?: string;
  } = {}): SeriesSummary[] {
    const study = this.store.get(studyInstanceUID);
    if (!study) return [];

    const results: SeriesSummary[] = [];

    for (const [seriesUID, instanceMap] of study) {
      const firstInstance = instanceMap.values().next().value as StoredInstance | undefined;
      if (!firstInstance) continue;

      const modality         = getTagValue(firstInstance.dicomFile, '00080060');
      const seriesDescription = getTagValue(firstInstance.dicomFile, '0008103E');
      const seriesNumber     = getTagValue(firstInstance.dicomFile, '00200011');

      if (filters.seriesInstanceUID && seriesUID !== filters.seriesInstanceUID) continue;
      if (filters.modality && modality !== filters.modality) continue;

      results.push({
        seriesInstanceUID: seriesUID,
        studyInstanceUID,
        modality,
        seriesDescription,
        seriesNumber,
        numberOfInstances: instanceMap.size,
      });
    }

    return results;
  }

  /**
   * Lists all instances for a series.
   */
  queryInstancesForSeries(studyInstanceUID: string, seriesInstanceUID: string): InstanceSummary[] {
    const instances = this.getSeriesInstances(studyInstanceUID, seriesInstanceUID);
    return instances.map(({ dicomFile }) => ({
      sopInstanceUID:    dicomFile.sopInstanceUID,
      sopClassUID:       dicomFile.sopClassUID,
      seriesInstanceUID: dicomFile.seriesInstanceUID,
      studyInstanceUID:  dicomFile.studyInstanceUID,
      instanceNumber:    getTagValue(dicomFile, '00200013'),
    }));
  }

  /**
   * Returns the total number of stored instances.
   */
  get totalInstances(): number {
    let count = 0;
    for (const study of this.store.values()) {
      for (const series of study.values()) {
        count += series.size;
      }
    }
    return count;
  }

  /**
   * Clears all stored data (useful for testing).
   */
  clear(): void {
    this.store.clear();
  }
}

/** Singleton store instance */
export const dicomStore = new DicomStore();
