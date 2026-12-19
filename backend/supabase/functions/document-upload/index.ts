// Starts an upload of a new document version and verifies the stored file
// before it becomes available. See ../_shared/document-handlers.ts.
import { handleDocumentUpload } from '../_shared/document-handlers.ts';
import { services } from '../_shared/supabase-services.ts';

declare const Deno: { serve(handler: (req: Request) => Promise<Response>): void };

Deno.serve((req) => handleDocumentUpload(req, services));
