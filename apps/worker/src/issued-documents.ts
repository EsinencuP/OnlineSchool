import { createHash } from 'node:crypto';
import { err, ok } from '@online-school/shared';
import {
  DOCUMENT_LOCALES,
  documentKey,
  documentNumber,
  documentSeal,
} from '@online-school/api/issued-documents';
import type {
  DocumentData,
  DocumentKind,
  TemplateContent,
} from '@online-school/api/issued-documents';
import type { PrivateUploads } from './pdf-exports.js';
import type { Handler } from './contracts.js';
import { renderIssuedDocument } from './issued-document-pdf.js';

/** Makes the files of a paper from its stored facts. A repeat finds the same bytes and changes nothing. */
export const issuedDocumentHandler =
  (storage: Pick<PrivateUploads, 'bucket' | 'putPdf'>): Handler =>
  async (tx, event, now) => {
    const row = await tx.issuedDocument.findUnique({
      where: { id: event.aggregate_id },
      include: { template: true, issued_document_file_document: { select: { locale: true } } },
    });
    if (!row) return err({ code: 'DOCUMENT_NOT_FOUND' });
    if (documentSeal(row.data) !== row.data_sha256) return err({ code: 'DOCUMENT_SEAL_BROKEN' });
    const bucket = storage.bucket();
    for (const locale of DOCUMENT_LOCALES) {
      if (row.issued_document_file_document.some((file) => file.locale === locale)) continue;
      const bytes = await renderIssuedDocument(
        {
          kind: row.kind as DocumentKind,
          number: documentNumber(row),
          issuedAt: row.issued_at,
          data: row.data as unknown as DocumentData,
          template: row.template.content as unknown as TemplateContent,
        },
        locale,
      );
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const key = documentKey(row.id, locale);
      await storage.putPdf(bucket, key, bytes, sha256);
      await tx.issuedDocumentFile.create({
        data: {
          document_id: row.id,
          locale,
          bucket,
          object_key: key,
          size_bytes: bytes.length,
          sha256,
          stored_at: now,
        },
      });
    }
    return ok(undefined);
  };
