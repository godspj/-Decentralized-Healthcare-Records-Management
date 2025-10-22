import { describe, it, expect, beforeEach } from 'vitest';
import { stringUtf8CV, uintCV, principalCV } from '@stacks/transactions';

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_PATIENT_ID = 101;
const ERR_INVALID_RECORD_ID = 102;
const ERR_INVALID_DATA = 103;
const ERR_RECORD_LIMIT_EXCEEDED = 104;
const ERR_INVALID_TIMESTAMP = 105;
const ERR_INVALID_HASH = 106;
const ERR_AUTHORITY_NOT_VERIFIED = 107;
const ERR_INVALID_RECORD_COUNT = 108;
const ERR_INVALID_DESCRIPTION = 109;

interface Record {
  recordId: number;
  description: string;
  encryptedData: string;
  dataHash: string;
  timestamp: number;
}

interface Metadata {
  patientId: string;
  timestamp: number;
  updater: string;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class RecordStorageMock {
  state: {
    nextRecordId: number;
    maxRecordsPerPatient: number;
    authorityContract: string | null;
    patientRecords: Map<string, { records: Record[] }>;
    recordMetadata: Map<number, Metadata>;
  } = {
    nextRecordId: 0,
    maxRecordsPerPatient: 100,
    authorityContract: null,
    patientRecords: new Map(),
    recordMetadata: new Map(),
  };
  blockHeight: number = 0;
  caller: string = 'ST1PATIENT';
  authorities: Set<string> = new Set(['ST1PATIENT']);

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextRecordId: 0,
      maxRecordsPerPatient: 100,
      authorityContract: null,
      patientRecords: new Map(),
      recordMetadata: new Map(),
    };
    this.blockHeight = 0;
    this.caller = 'ST1PATIENT';
    this.authorities = new Set(['ST1PATIENT']);
  }

  getRecords(patientId: string): Result<{ records: Record[] }> {
    return { ok: true, value: this.state.patientRecords.get(patientId) || { records: [] } };
  }

  getRecordMetadata(recordId: number): Result<Metadata | null> {
    return { ok: true, value: this.state.recordMetadata.get(recordId) || null };
  }

  getRecordCount(): Result<number> {
    return { ok: true, value: this.state.nextRecordId };
  }

  setAuthorityContract(contractPrincipal: string): Result<boolean> {
    if (contractPrincipal === 'SP000000000000000000002Q6VF78') return { ok: false, value: ERR_INVALID_PATIENT_ID };
    if (this.state.authorityContract !== null) return { ok: false, value: ERR_AUTHORITY_NOT_VERIFIED };
    this.state.authorityContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setMaxRecords(newMax: number): Result<boolean> {
    if (newMax <= 0) return { ok: false, value: ERR_INVALID_RECORD_COUNT };
    if (!this.state.authorityContract) return { ok: false, value: ERR_AUTHORITY_NOT_VERIFIED };
    this.state.maxRecordsPerPatient = newMax;
    return { ok: true, value: true };
  }

  addRecord(patientId: string, description: string, encryptedData: string, dataHash: string): Result<number> {
    if (!this.state.authorityContract) return { ok: false, value: ERR_AUTHORITY_NOT_VERIFIED };
    if (this.caller !== patientId) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (patientId === 'SP000000000000000000002Q6VF78') return { ok: false, value: ERR_INVALID_PATIENT_ID };
    if (!description || description.length > 100) return { ok: false, value: ERR_INVALID_DESCRIPTION };
    if (!encryptedData || encryptedData.length > 256) return { ok: false, value: ERR_INVALID_DATA };
    if (!dataHash || dataHash.length > 64) return { ok: false, value: ERR_INVALID_HASH };
    const records = this.getRecords(patientId).value.records;
    if (records.length >= this.state.maxRecordsPerPatient) return { ok: false, value: ERR_RECORD_LIMIT_EXCEEDED };
    const recordId = this.state.nextRecordId;
    const newRecord: Record = { recordId, description, encryptedData, dataHash, timestamp: this.blockHeight };
    this.state.patientRecords.set(patientId, { records: [...records, newRecord] });
    this.state.recordMetadata.set(recordId, { patientId, timestamp: this.blockHeight, updater: this.caller });
    this.state.nextRecordId++;
    return { ok: true, value: recordId };
  }

  updateRecord(recordId: number, description: string, encryptedData: string, dataHash: string): Result<boolean> {
    const metadata = this.state.recordMetadata.get(recordId);
    if (!metadata) return { ok: false, value: ERR_INVALID_RECORD_ID };
    if (this.caller !== metadata.patientId) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (!description || description.length > 100) return { ok: false, value: ERR_INVALID_DESCRIPTION };
    if (!encryptedData || encryptedData.length > 256) return { ok: false, value: ERR_INVALID_DATA };
    if (!dataHash || dataHash.length > 64) return { ok: false, value: ERR_INVALID_HASH };
    const patientId = metadata.patientId;
    const records = this.getRecords(patientId).value.records;
    const updatedRecords = records.map(r =>
      r.recordId === recordId ? { ...r, description, encryptedData, dataHash, timestamp: this.blockHeight } : r
    );
    this.state.patientRecords.set(patientId, { records: updatedRecords });
    this.state.recordMetadata.set(recordId, { patientId, timestamp: this.blockHeight, updater: this.caller });
    return { ok: true, value: true };
  }
}

describe('RecordStorage', () => {
  let contract: RecordStorageMock;

  beforeEach(() => {
    contract = new RecordStorageMock();
  });

  it('adds a record successfully', () => {
    contract.setAuthorityContract('ST2AUTH');
    const result = contract.addRecord('ST1PATIENT', 'Blood Test', 'encrypted-data-123', 'hash-123');
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const records = contract.getRecords('ST1PATIENT').value.records;
    expect(records[0]).toEqual({
      recordId: 0,
      description: 'Blood Test',
      encryptedData: 'encrypted-data-123',
      dataHash: 'hash-123',
      timestamp: 0,
    });
    const metadata = contract.getRecordMetadata(0).value;
    expect(metadata).toEqual({ patientId: 'ST1PATIENT', timestamp: 0, updater: 'ST1PATIENT' });
  });

  it('rejects add record without authority contract', () => {
    const result = contract.addRecord('ST1PATIENT', 'Blood Test', 'encrypted-data-123', 'hash-123');
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_AUTHORITY_NOT_VERIFIED);
  });

  it('rejects add record by unauthorized caller', () => {
    contract.setAuthorityContract('ST2AUTH');
    contract.caller = 'ST2FAKE';
    const result = contract.addRecord('ST1PATIENT', 'Blood Test', 'encrypted-data-123', 'hash-123');
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it('rejects add record with invalid description', () => {
    contract.setAuthorityContract('ST2AUTH');
    const result = contract.addRecord('ST1PATIENT', '', 'encrypted-data-123', 'hash-123');
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_DESCRIPTION);
  });

  it('rejects add record with invalid data', () => {
    contract.setAuthorityContract('ST2AUTH');
    const result = contract.addRecord('ST1PATIENT', 'Blood Test', '', 'hash-123');
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_DATA);
  });

  it('rejects add record with invalid hash', () => {
    contract.setAuthorityContract('ST2AUTH');
    const result = contract.addRecord('ST1PATIENT', 'Blood Test', 'encrypted-data-123', '');
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_HASH);
  });

  it('rejects add record when limit exceeded', () => {
    contract.setAuthorityContract('ST2AUTH');
    contract.state.maxRecordsPerPatient = 1;
    contract.addRecord('ST1PATIENT', 'Blood Test', 'encrypted-data-123', 'hash-123');
    const result = contract.addRecord('ST1PATIENT', 'X-Ray', 'encrypted-data-456', 'hash-456');
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_RECORD_LIMIT_EXCEEDED);
  });

  it('updates a record successfully', () => {
    contract.setAuthorityContract('ST2AUTH');
    contract.addRecord('ST1PATIENT', 'Blood Test', 'encrypted-data-123', 'hash-123');
    const result = contract.updateRecord(0, 'Updated Test', 'encrypted-data-456', 'hash-456');
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const records = contract.getRecords('ST1PATIENT').value.records;
    expect(records[0]).toEqual({
      recordId: 0,
      description: 'Updated Test',
      encryptedData: 'encrypted-data-456',
      dataHash: 'hash-456',
      timestamp: 0,
    });
    const metadata = contract.getRecordMetadata(0).value;
    expect(metadata).toEqual({ patientId: 'ST1PATIENT', timestamp: 0, updater: 'ST1PATIENT' });
  });

  it('rejects update for non-existent record', () => {
    contract.setAuthorityContract('ST2AUTH');
    const result = contract.updateRecord(99, 'Updated Test', 'encrypted-data-456', 'hash-456');
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_RECORD_ID);
  });

  it('rejects update by unauthorized caller', () => {
    contract.setAuthorityContract('ST2AUTH');
    contract.addRecord('ST1PATIENT', 'Blood Test', 'encrypted-data-123', 'hash-123');
    contract.caller = 'ST2FAKE';
    const result = contract.updateRecord(0, 'Updated Test', 'encrypted-data-456', 'hash-456');
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it('sets max records successfully', () => {
    contract.setAuthorityContract('ST2AUTH');
    const result = contract.setMaxRecords(50);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.maxRecordsPerPatient).toBe(50);
  });

  it('rejects max records change without authority contract', () => {
    const result = contract.setMaxRecords(50);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_AUTHORITY_NOT_VERIFIED);
  });

  it('returns correct record count', () => {
    contract.setAuthorityContract('ST2AUTH');
    contract.addRecord('ST1PATIENT', 'Blood Test', 'encrypted-data-123', 'hash-123');
    contract.addRecord('ST1PATIENT', 'X-Ray', 'encrypted-data-456', 'hash-456');
    const result = contract.getRecordCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });
});