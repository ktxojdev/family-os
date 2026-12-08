import pkg from 'rrule';
import type { CalendarEvent } from './types.js';

const { rrulestr } = pkg;

export function expandEventsForRange(
  events: CalendarEvent[],
  rangeStartIso: string,
  rangeEndIso: string
): CalendarEvent[] {
  const rangeStart = new Date(rangeStartIso);
  const rangeEnd = new Date(rangeEndIso);
  const results: CalendarEvent[] = [];

  for (const ev of events) {
    const evStart = new Date(ev.startAt);
    const evEnd = new Date(ev.endAt);
    const durationMs = Math.max(0, evEnd.getTime() - evStart.getTime());

    if (!ev.rrule) {
      if (evEnd >= rangeStart && evStart <= rangeEnd) {
        results.push(ev);
      }
      continue;
    }

    try {
      const normalizedRule = ev.rrule.replace(/^RRULE:/i, '').trim();
      const rule = rrulestr(normalizedRule, { dtstart: evStart });
      // Expand starting slightly before rangeStart to catch multi-day recurring events
      const lookbackStart = new Date(rangeStart.getTime() - durationMs - 86400_000);
      const occurrences = rule.between(lookbackStart, rangeEnd, true);

      for (const occ of occurrences.slice(0, 500)) {
        const instStart = occ;
        const instEnd = new Date(occ.getTime() + durationMs);
        if (instEnd >= rangeStart && instStart <= rangeEnd) {
          results.push({
            ...ev,
            id: `${ev.id}::${instStart.toISOString()}`,
            masterEventId: ev.id,
            isRecurringInstance: true,
            startAt: instStart.toISOString(),
            endAt: instEnd.toISOString(),
          });
        }
      }
    } catch {
      // Fallback if malformed RRULE from external feed
      if (evEnd >= rangeStart && evStart <= rangeEnd) {
        results.push(ev);
      }
    }
  }

  return results.sort((a, b) => a.startAt.localeCompare(b.startAt));
}
