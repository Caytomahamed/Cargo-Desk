import { load, save } from './memory/store.ts';

export function timingSettings(): { testMode: boolean } {
  try { return { testMode: load('settings.json').testMode === true }; }
  catch (e: any) { if (e.code === 'ENOENT') return { testMode:false }; throw e; }
}
export function setTimingSettings(testMode: boolean) {
  if (typeof testMode !== 'boolean') throw new Error('Choose a timing mode');
  save('settings.json',{testMode}); return timingSettings();
}
export function offerDurations() {
  const test = timingSettings().testMode;
  return { offer: (test ? 1 : 10) * 60000, waiting: (test ? 2 : 30) * 60000 };
}
