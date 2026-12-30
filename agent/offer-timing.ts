import { load, save } from './memory/store.ts';

export type TimingSettings = { offerMinutes: number; waitingMinutes: number; reminderMinutes: number; staffAlertMinutes: number };
export const DEFAULT_TIMING: TimingSettings = { offerMinutes: 5, waitingMinutes: 5, reminderMinutes: 2, staffAlertMinutes: 2 };

function minutes(value: unknown, label: string): number {
  const n = typeof value === 'string' && value.trim() === '' ? NaN : Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > 1440) throw new Error(`${label} must be greater than 0 and at most 1440 minutes`);
  return n;
}

export function timingSettings(): TimingSettings {
  try {
    const saved = load('settings.json');
    const fallback = (value: unknown, key: keyof TimingSettings) => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : DEFAULT_TIMING[key];
    return {
      offerMinutes: fallback(saved?.offerMinutes, 'offerMinutes'),
      waitingMinutes: fallback(saved?.waitingMinutes, 'waitingMinutes'),
      reminderMinutes: fallback(saved?.reminderMinutes, 'reminderMinutes'),
      staffAlertMinutes: fallback(saved?.staffAlertMinutes, 'staffAlertMinutes'),
    };
  } catch (e: any) { if (e.code === 'ENOENT') return { ...DEFAULT_TIMING }; throw e; }
}

export function setTimingSettings(input: { offerMinutes?: unknown; waitingMinutes?: unknown; reminderMinutes?: unknown; staffAlertMinutes?: unknown }) {
  if (!input || typeof input !== 'object') throw new Error('Choose the timing limits');
  const current = timingSettings();
  const next: TimingSettings = {
    offerMinutes: input.offerMinutes === undefined ? current.offerMinutes : minutes(input.offerMinutes, 'Driver agreement time'),
    waitingMinutes: input.waitingMinutes === undefined ? current.waitingMinutes : minutes(input.waitingMinutes, 'No-driver waiting time'),
    reminderMinutes: input.reminderMinutes === undefined ? current.reminderMinutes : minutes(input.reminderMinutes, 'Customer reminder time'),
    staffAlertMinutes: input.staffAlertMinutes === undefined ? current.staffAlertMinutes : minutes(input.staffAlertMinutes, 'Staff alert time'),
  };
  save('settings.json', next);
  return timingSettings();
}

export function offerDurations() {
  const settings = timingSettings();
  return { offer: settings.offerMinutes * 60000, waiting: settings.waitingMinutes * 60000 };
}
