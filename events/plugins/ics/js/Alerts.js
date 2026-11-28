// @ts-check

import { Duration } from 'pimpinela-events/Duration.js';
import { Ics } from './Ics.js';
import { IcsTime } from './IcsTime.js';

/**
 * The `alerts` of an event (RFC 8984, 4.5.2) against its `VALARM` components (RFC 5545, 3.6.6, and the `UID` and `ACKNOWLEDGED` of RFC 9074):
 *
 * | JSCalendar `Alert` | `VALARM` |
 * |---|---|
 * | the id of the alert | `UID` (so it comes back with the same id; a file without it gets `a1`, `a2`...) |
 * | `trigger` `OffsetTrigger` `{offset: "-PT15M", relativeTo: "end"}` | `TRIGGER;RELATED=END:-PT15M` (`relativeTo` is `start` unless it is said) |
 * | `trigger` `AbsoluteTrigger` `{when}` | `TRIGGER;VALUE=DATE-TIME:20261230T080000Z` |
 * | `action` `display` or `email` | `ACTION:DISPLAY` or `EMAIL`, with the title as `DESCRIPTION` (and `SUMMARY`, which an email needs) |
 * | `acknowledged` | `ACKNOWLEDGED` |
 *
 * An `AUDIO` or `PROCEDURE` alarm is read as `display`: JSCalendar has no other action. What a `VALARM` says beyond this (`REPEAT`, `DURATION`, `ATTACH`, attendees of an email) is not kept.
 */
export class Alerts {
  /** @type {Record<string, string>} */
  static ACTIONS = { display: 'DISPLAY', email: 'EMAIL' };

  /**
   * @param {Record<string, any> | undefined} alerts The `alerts` of an event
   * @param {string} title What an alarm says when it goes off
   * @returns {Ics.Component[]} One `VALARM` for each alert that has a trigger it can write
   */
  static write(alerts, title) {
    /** @type {Ics.Component[]} */
    const alarms = [];
    for (const [id, alert] of Object.entries(alerts ?? {})) {
      const trigger = alert?.trigger;
      /** @type {Ics.Property | null} */
      let line = null;
      if (trigger?.offset !== undefined && Duration.parse(trigger.offset, { signed: true })) {
        line = Ics.property('TRIGGER', trigger.offset, trigger.relativeTo === 'end' ? { RELATED: 'END' } : {});
      } else if (trigger?.when !== undefined && IcsTime.formatUtc(trigger.when)) {
        line = Ics.property('TRIGGER', /** @type {string} */ (IcsTime.formatUtc(trigger.when)), { VALUE: 'DATE-TIME' });
      }
      if (!line) continue;
      const action = alert.action === 'email' ? 'email' : 'display';
      const text = Ics.escape(title || 'Reminder');
      const acknowledged = alert.acknowledged ? IcsTime.formatUtc(alert.acknowledged) : null;
      alarms.push(Ics.component('VALARM', [
        Ics.property('UID', Ics.escape(id)), Ics.property('ACTION', Alerts.ACTIONS[action]), line,
        ...(action === 'email' ? [Ics.property('SUMMARY', text)] : []), Ics.property('DESCRIPTION', text),
        ...(acknowledged ? [Ics.property('ACKNOWLEDGED', acknowledged)] : [])
      ]));
    }
    return alarms;
  }

  /**
   * @param {Ics.Component[]} components The components of a `VEVENT`; the `VALARM`s are the ones used
   * @returns {Record<string, any> | undefined} The `alerts`, by id; nothing if there are none
   */
  static read(components) {
    /** @type {Record<string, any>} */
    const alerts = {};
    for (const alarm of components.filter(component => component.name === 'VALARM')) {
      const trigger = Ics.first(alarm, 'TRIGGER');
      if (!trigger) continue;
      const offset = trigger.value.trim().replace(/^\+/, '');
      /** @type {Record<string, any> | null} */
      let read = null;
      if (trigger.params.VALUE?.toUpperCase() === 'DATE-TIME') {
        const when = IcsTime.parseUtc(offset);
        if (when) read = { '@type': 'AbsoluteTrigger', when };
      } else if (Duration.parse(offset, { signed: true })) {
        read = { '@type': 'OffsetTrigger', offset, ...(trigger.params.RELATED?.toUpperCase() === 'END' && { relativeTo: 'end' }) };
      }
      if (!read) continue;
      const action = Object.keys(Alerts.ACTIONS).find(name => Alerts.ACTIONS[name] === Ics.first(alarm, 'ACTION')?.value.toUpperCase()) ?? 'display';
      const acknowledged = IcsTime.parseUtc(Ics.first(alarm, 'ACKNOWLEDGED')?.value ?? '');
      const given = Ics.unescape(Ics.first(alarm, 'UID')?.value ?? '');
      const id = given && !Object.hasOwn(alerts, given) ? given : `a${Object.keys(alerts).length + 1}`;
      alerts[id] = { '@type': 'Alert', trigger: read, action, ...(acknowledged && { acknowledged }) };
    }
    return Object.keys(alerts).length ? alerts : undefined;
  }
}
