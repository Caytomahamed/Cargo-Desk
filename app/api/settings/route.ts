import { timingSettings, setTimingSettings } from '../../../agent/offer-timing.ts';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET() { return Response.json(timingSettings()); }
export async function POST(request: Request) {
  try { const body = await request.json(); return Response.json(setTimingSettings(body.testMode)); }
  catch { return Response.json({error:'Invalid timing setting'}, {status:400}); }
}
