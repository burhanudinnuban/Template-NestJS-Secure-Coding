/**
 * The subset of the Multer file object the service needs. Declaring our own interface
 * keeps the service independent from the HTTP layer (easy to test and to reuse).
 */
export interface UploadedFileInput {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}
