// Fixed English UI & API copy for admin knowledge-base PDF uploads. Zero emoji.

export const MAX_PDF_BYTES = 52_428_800; // 50 MB (Supabase Storage free-plan cap)

export const KB_MESSAGES = {
  tooLarge:
    "File exceeds 50 MB. Please compress the PDF first (e.g., ilovepdf.com/compress_pdf, Adobe Acrobat -> Reduce File Size, or Print to PDF at lower image quality), or ask a developer to run the ingest script.",
  notPdfExt: "Only PDF (.pdf) files are allowed.",
  invalidFilename: "Invalid PDF filename.",
  invalidPdfBytes: "Not a valid PDF file.",
  tooManyPages: "PDF exceeds the 300-page limit.",
  noReadableText: "No readable text could be extracted from this PDF.",
  expired: "Expired (processing paused for over 2 hours).",
  notReady: "Document is not ready to publish yet.",
  jobNotFound: "Upload job not found.",
  docNotFound: "Document not found.",
  confirmNameMismatch: "Typed document name does not match exactly.",
  unconfigured: "Supabase or embedding service is not configured yet.",
  rateLimited: "Too many requests. Please wait a moment.",
  forbidden: "Only admins can manage the knowledge base.",
  genericError: "Something went wrong. Please try again.",
  published: "Document is active and now used by Minerva.",
  cancelled: "Upload cancelled.",
  deleted: "Document removed from the knowledge base.",
  uploadFailed: "File upload to storage failed. Check your connection and try again.",
};

export const KB_STATUS_LABELS = {
  awaiting_upload: "Awaiting upload",
  extracting: "Extracting text",
  ocr: "OCR image pages",
  embedding: "Generating embeddings",
  ready: "Ready for review",
  publishing: "Publishing",
  published: "Active",
  failed: "Failed",
  cancelled: "Cancelled",
};

export function duplicatePdfMessage(docName) {
  return `This PDF is identical to the existing document ${docName}.`;
}
