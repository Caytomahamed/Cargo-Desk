import { seedReminderTest } from '../../../agent/seed-reminder-test.ts';

export const runtime = 'nodejs';
export async function POST() {
  try { return Response.json({ restored: seedReminderTest() }); }
  catch (e) { return Response.json({ error:e instanceof Error ? e.message : 'Could not reset demo data' }, { status:400 }); }
}
