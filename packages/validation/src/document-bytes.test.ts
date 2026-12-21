import { describe, expect, it } from 'vitest';
import { DOCUMENT_MAX_BYTES } from './documents';
import { documentSizeError, isPreviewableImage, sniffDocumentType } from './document-bytes';

const PDF = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]);
const HTML = Uint8Array.from([0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e]);

function heif(brand: string): Uint8Array {
  const bytes = new Uint8Array(16);
  bytes.set([0, 0, 0, 16], 0);
  bytes.set([0x66, 0x74, 0x79, 0x70], 4);
  bytes.set(
    [...brand].map((ch) => ch.charCodeAt(0)),
    8,
  );
  return bytes;
}

describe('document file rules', () => {
  it('accepts PDF, JPEG, PNG and HEIC/HEIF magic bytes', () => {
    expect(sniffDocumentType(PDF)).toBe('application/pdf');
    expect(sniffDocumentType(JPEG)).toBe('image/jpeg');
    expect(sniffDocumentType(PNG)).toBe('image/png');
    expect(sniffDocumentType(heif('heic'))).toBe('image/heic');
    expect(sniffDocumentType(heif('mif1'))).toBe('image/heif');
  });

  it('rejects renamed files whose content is not an allowed type', () => {
    expect(sniffDocumentType(HTML)).toBeNull();
    expect(sniffDocumentType(Uint8Array.from([0x3c, 0x73, 0x76, 0x67]))).toBeNull();
    expect(sniffDocumentType(Uint8Array.from([0x4d, 0x5a, 0x90, 0]))).toBeNull();
    expect(sniffDocumentType(new Uint8Array())).toBeNull();
  });

  it('enforces the 20 MB limit and empty files', () => {
    expect(documentSizeError(0)).toBe('Choose a file to upload');
    expect(documentSizeError(DOCUMENT_MAX_BYTES)).toBeNull();
    expect(documentSizeError(DOCUMENT_MAX_BYTES + 1)).toBe('Files can be up to 20 MB');
  });

  it('previews JPEG and PNG only', () => {
    expect(isPreviewableImage('image/jpeg')).toBe(true);
    expect(isPreviewableImage('image/png')).toBe(true);
    expect(isPreviewableImage('image/heic')).toBe(false);
    expect(isPreviewableImage('application/pdf')).toBe(false);
  });
});
