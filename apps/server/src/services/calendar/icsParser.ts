import ICAL from 'ical.js';

export interface ParsedIcsEvent {
  uid: string;
  title: string;
  description: string;
  location: string;
  startAt: string;
  endAt: string;
  allDay: boolean;
  rrule: string | null;
}

export function parseIcsString(icsContent: string): ParsedIcsEvent[] {
  const jcalData = ICAL.parse(icsContent);
  const vcalendar = new ICAL.Component(jcalData);
  const vevents = vcalendar.getAllSubcomponents('vevent');
  const parsed: ParsedIcsEvent[] = [];

  for (const veventComp of vevents) {
    try {
      const event = new ICAL.Event(veventComp);
      if (!event.startDate) continue;

      const statusProp = veventComp.getFirstPropertyValue('status');
      if (typeof statusProp === 'string' && statusProp.toUpperCase() === 'CANCELLED') {
        continue;
      }

      const isAllDay = Boolean(event.startDate.isDate);
      const startJs = event.startDate.toJSDate();
      let endJs = event.endDate ? event.endDate.toJSDate() : new Date(startJs.getTime() + 3600_000);
      if (endJs <= startJs) {
        endJs = new Date(startJs.getTime() + (isAllDay ? 86400_000 : 3600_000));
      }

      const rruleVal = veventComp.getFirstPropertyValue('rrule');
      const rruleStr = rruleVal ? rruleVal.toString() : null;

      parsed.push({
        uid: event.uid || `${startJs.toISOString()}-${event.summary || 'untitled'}`,
        title: event.summary || 'Untitled Event',
        description: event.description || '',
        location: event.location || '',
        startAt: startJs.toISOString(),
        endAt: endJs.toISOString(),
        allDay: isAllDay,
        rrule: rruleStr,
      });
    } catch {
      // Skip individual malformed VEVENT entries
    }
  }

  return parsed;
}

export function buildIcsEventPayload(input: {
  uid: string;
  title: string;
  description: string;
  location: string;
  startAt: string;
  endAt: string;
  allDay: boolean;
  rrule?: string | null;
}): string {
  const comp = new ICAL.Component(['vcalendar', [], []]);
  comp.updatePropertyWithValue('prodid', '-//FamilyOS//SelfHosted Calendar//EN');
  comp.updatePropertyWithValue('version', '2.0');

  const vevent = new ICAL.Component('vevent');
  const event = new ICAL.Event(vevent);
  event.uid = input.uid;
  event.summary = input.title;
  event.description = input.description || '';
  event.location = input.location || '';

  const startDate = ICAL.Time.fromJSDate(new Date(input.startAt), true);
  const endDate = ICAL.Time.fromJSDate(new Date(input.endAt), true);
  if (input.allDay) {
    startDate.isDate = true;
    endDate.isDate = true;
  }
  event.startDate = startDate;
  event.endDate = endDate;

  vevent.updatePropertyWithValue('dtstamp', ICAL.Time.now());
  if (input.rrule) {
    try {
      const clean = input.rrule.replace(/^RRULE:/i, '');
      vevent.updatePropertyWithValue('rrule', ICAL.Recur.fromString(clean));
    } catch {
      // Ignore invalid rrule string on export
    }
  }

  comp.addSubcomponent(vevent);
  return comp.toString();
}
