import { NextResponse, type NextRequest } from 'next/server';
import { readAssurance } from '@/lib/assurance';
import { DOCUMENT_MAX_BYTES } from '@/lib/document-bytes';
import { proxyDocumentUpload } from '@/lib/document-upload';
import { requireSupabaseConfig, supabaseConfig } from '@/lib/env';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function optionalField(form: FormData, name: string): string | null {
  const value = form.get(name);
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

export async function POST(request: NextRequest) {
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

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json(
      { error: 'Invalid request' },
      { status: 400, headers: { 'Cache-Control': 'private, no-store, max-age=0' } },
    );
  }

  const documentId =
    typeof form.get('documentId') === 'string' ? String(form.get('documentId')) : '';
  const file = form.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: 'Choose a file to upload' },
      { status: 400, headers: { 'Cache-Control': 'private, no-store, max-age=0' } },
    );
  }
  if (file.size > DOCUMENT_MAX_BYTES) {
    return NextResponse.json(
      { error: 'Files can be up to 20 MB' },
      { status: 400, headers: { 'Cache-Control': 'private, no-store, max-age=0' } },
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  return proxyDocumentUpload(
    {
      documentId,
      filename: file.name || 'document',
      bytes,
      label: optionalField(form, 'label'),
      effectiveFrom: optionalField(form, 'effectiveFrom'),
      effectiveTo: optionalField(form, 'effectiveTo'),
      makeCurrent: optionalField(form, 'makeCurrent') !== 'false',
    },
    {
      assurance,
      accessToken: sessionData.session?.access_token ?? null,
      supabaseUrl: config.url,
      publishableKey: config.publishableKey,
    },
  );
}
