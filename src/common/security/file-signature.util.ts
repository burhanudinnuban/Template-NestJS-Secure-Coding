/**
 * File type detection using "magic numbers" (the first bytes of the file).
 *
 * NEVER trust the file extension or the `Content-Type` sent by the client — both are
 * fully controlled by the attacker. We compare the declared MIME type against the
 * real file signature.
 */

const OOXML_MIME_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', // .docx
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', // .xlsx
  'application/vnd.openxmlformats-officedocument.presentationml.presentation', // .pptx
]);

interface FileSignature {
  mimeType: string;
  matches: (buffer: Buffer) => boolean;
}

const startsWithBytes = (buffer: Buffer, bytes: number[], offset = 0): boolean =>
  buffer.length >= offset + bytes.length && bytes.every((byte, i) => buffer[offset + i] === byte);

const asciiAt = (buffer: Buffer, start: number, end: number): string =>
  buffer.length >= end ? buffer.toString('latin1', start, end) : '';

const SIGNATURES: FileSignature[] = [
  {
    mimeType: 'image/png',
    matches: (b) => startsWithBytes(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  },
  { mimeType: 'image/jpeg', matches: (b) => startsWithBytes(b, [0xff, 0xd8, 0xff]) },
  {
    mimeType: 'image/gif',
    matches: (b) => ['GIF87a', 'GIF89a'].includes(asciiAt(b, 0, 6)),
  },
  {
    mimeType: 'image/webp',
    matches: (b) => asciiAt(b, 0, 4) === 'RIFF' && asciiAt(b, 8, 12) === 'WEBP',
  },
  { mimeType: 'application/pdf', matches: (b) => asciiAt(b, 0, 5) === '%PDF-' },
  {
    mimeType: 'application/zip',
    matches: (b) => startsWithBytes(b, [0x50, 0x4b, 0x03, 0x04]),
  },
];

/** Returns the detected MIME type, or `null` when the signature is unknown. */
export function detectMimeType(buffer: Buffer): string | null {
  return SIGNATURES.find((signature) => signature.matches(buffer))?.mimeType ?? null;
}

/** True when the real file content matches the MIME type declared by the client. */
export function isSignatureMatchingMimeType(buffer: Buffer, declaredMimeType: string): boolean {
  const detected = detectMimeType(buffer);
  if (!detected) {
    return false;
  }
  // Office Open XML documents are ZIP containers.
  if (OOXML_MIME_TYPES.has(declaredMimeType)) {
    return detected === 'application/zip';
  }
  return detected === declaredMimeType;
}
