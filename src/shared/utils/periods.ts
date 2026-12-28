// The session log and Trends share calendar ranges. Coach and the lab expose
// a smaller set that also includes the latest session.
export const SESSION_DAYS = [1, 3, 7, 30] as const;
export const COACH_PERIODS = ['last', 7, 30] as const;

export const dayOptions = SESSION_DAYS.map(days => [days, days === 1 ? 'Today' : `${days} days`] as const);
export const coachLabels = { last: 'Last session', 7: 'Last 7 days', 30: 'Last 30 days' } as const;

export function coachPeriod(value: unknown) {
  return COACH_PERIODS.find(period => String(period) === value);
}
