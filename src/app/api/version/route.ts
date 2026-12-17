import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NextResponse } from 'next/server';

// Leia em runtime. O standalone já leva .next/BUILD_ID na imagem final.
export const dynamic = 'force-dynamic';

function idDoBuild() {
  try {
    return readFileSync(join(process.cwd(), '.next', 'BUILD_ID'), 'utf8').trim();
  } catch {
    return null;
  }
}

const CURRENT_VERSION =
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ||
  process.env.GIT_COMMIT_SHA ||
  idDoBuild() ||
  'desenvolvimento';

const BUILD_TIME = new Date().toISOString();

export async function GET() {
  return NextResponse.json(
    {
      version: CURRENT_VERSION,
      buildTime: BUILD_TIME,
      timestamp: Date.now(),
      status: 'ok',
    },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
        'Pragma': 'no-cache',
        'Expires': '0',
      },
    }
  );
}
