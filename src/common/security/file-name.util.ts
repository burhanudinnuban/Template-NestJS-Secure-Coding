const MAX_FILE_NAME_LENGTH = 255;

/**
 * Cleans a client-provided file name so it is safe to store and display.
 * The sanitized name is only used as metadata — storage keys are always generated
 * server-side (never derived from user input) to prevent path traversal.
 */
export function sanitizeFileName(fileName: string): string {
  const baseName = fileName.split(/[\\/]/).pop() ?? '';
  const cleaned = baseName
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex -- intentionally strips control characters
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_')
    .replace(/^\.+/, '')
    .trim();
  return (cleaned || 'file').slice(0, MAX_FILE_NAME_LENGTH);
}

/**
 * Builds a safe `Content-Disposition` header value (RFC 6266 / RFC 5987),
 * with an ASCII fallback and a UTF-8 encoded file name.
 */
export function buildContentDisposition(
  fileName: string,
  type: 'attachment' | 'inline' = 'attachment',
): string {
  const asciiFallback = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${type}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}
