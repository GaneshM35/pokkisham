// Issues a 60-second signed download URL after the database authorizes the
// caller (and audits the download). See ../_shared/document-handlers.ts.
import { handleDocumentUrl } from '../_shared/document-handlers.ts';
import { services } from '../_shared/supabase-services.ts';

declare const Deno: { serve(handler: (req: Request) => Promise<Response>): void };

Deno.serve((req) => handleDocumentUrl(req, services));
