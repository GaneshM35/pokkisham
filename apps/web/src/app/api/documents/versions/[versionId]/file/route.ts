import { NextResponse, type NextRequest } from 'next/server';
import { readAssurance } from '@/lib/assurance';
import { streamAuthorizedDocument } from '@/lib/document-file';
import { requireSupabaseConfig, supabaseConfig } from '@/lib/env';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ versionId: string }> },
) {
  const { versionId } = await context.params;
  const inline = request.nextUrl.searchParams.get('disposition') === 'inline';
  if (supabaseConfig.status !== 'configured') {
    return NextResponse.json(
      { error: 'Not configured' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store, max-age=0' } },
    );
  }

  const config = requireSupabaseConfig();
  const supabase = await createSupabaseServerClient();
  const assurance = await readAssurance(supabase);
  const { data: sessionData } = await supabase.auth.getSession();

  return streamAuthorizedDocument(
    versionId,
    {
      assurance,
      accessToken: sessionData.session?.access_token ?? null,
      supabaseUrl: config.url,
      publishableKey: config.publishableKey,
      async readVersion(id) {
        const { data } = await supabase
          .from('document_versions')
          .select('mime_type, original_filename, status')
          .eq('id', id)
          .maybeSingle();
        if (!data) return null;
        return {
          mimeType: data.mime_type,
          originalFilename: data.original_filename,
          status: data.status,
        };
      },
    },
    { inline },
  );
}
