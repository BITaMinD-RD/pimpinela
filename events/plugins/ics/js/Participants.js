// @ts-check

import { ContactReference } from 'pimpinela-events/ContactReference.js';
import { Ics } from './Ics.js';

/**
 * The `participants` of an event against `ORGANIZER` and `ATTENDEE` (RFC 5545, 3.8.4), as data in `ROLES`, `KINDS` and `STATUSES`:
 *
 * | `Participant` | iCalendar |
 * |---|---|
 * | `name`, `email` | `CN`, and `mailto:` as the address |
 * | `kind` | `CUTYPE` (`individual`, `group`, `location` as `ROOM`, `resource`) |
 * | `roles` `owner` | an `ORGANIZER` line |
 * | `roles` `attendee`, `optional`, `informational`, `chair` | an `ATTENDEE` line with `ROLE` (`REQ-PARTICIPANT` is the default and is not written) |
 * | `participationStatus` | `PARTSTAT` |
 * | `expectReply` | `RSVP` |
 * | a reference to contacts (`MODEL.md` 2.7) | `X-PIM-CONTACT`, and the address is `urn:pim:contacts:<id>` if there is no email |
 * | a participant with no email and no reference | the address `urn:pim:participant:<id>`, which gives its id back |
 *
 * `resolve` (an id of contacts to `{name, email, kind}`) says what the entry says now, and wins over the copy in the `Participant`. The `ORGANIZER` and the `ATTENDEE` of one address are one participant.
 * What is lost: `sendTo`, `invitedBy`, `delegatedTo`, `members`, `language`, `scheduleAgent` and the ids of the participants (a file gives `p1`, `p2`..., except for the address above).
 */
export class Participants {
  /** @type {Record<string, string>} The `kind` of JSCalendar and the `CUTYPE` of iCalendar */
  static KINDS = { individual: 'INDIVIDUAL', group: 'GROUP', location: 'ROOM', resource: 'RESOURCE' };

  /** @type {Record<string, string>} The `participationStatus` of JSCalendar and the `PARTSTAT` of iCalendar */
  static STATUSES = { accepted: 'ACCEPTED', declined: 'DECLINED', tentative: 'TENTATIVE', 'needs-action': 'NEEDS-ACTION', delegated: 'DELEGATED' };

  /** The `ROLE` of an `ATTENDEE`, the roles that say it (the first that the participant has) and what reading it gives; `REQ-PARTICIPANT` is the default */
  static ROLES = [
    { role: 'CHAIR', when: 'chair', gives: { chair: true, attendee: true } },
    { role: 'OPT-PARTICIPANT', when: 'optional', gives: { optional: true, attendee: true } },
    { role: 'NON-PARTICIPANT', when: 'informational', gives: { informational: true } },
    { role: 'REQ-PARTICIPANT', when: null, gives: { attendee: true } }
  ];

  static #ID_ADDRESS = 'urn:pim:participant:';

  /**
   * @param {Record<string, any>} event
   * @param {(id: string) => {name?: string, email?: string, kind?: string} | null | undefined} [resolve]
   * @returns {Ics.Property[]} `ORGANIZER` and `ATTENDEE` lines; a participant that has no address, no name and no reference is not written
   */
  static write(event, resolve) {
    /** @type {Ics.Property[]} */
    const lines = [];
    for (const [id, person] of Object.entries(event.participants ?? {})) {
      const [reference] = ContactReference.idsOf(person);
      const entry = reference !== undefined && resolve ? resolve(reference) : null;
      const [name, email, kind] = [entry?.name ?? person.name, entry?.email ?? person.email, entry?.kind ?? person.kind];
      const address = email ? `mailto:${email}` : reference !== undefined ? `${ContactReference.PREFIX}${reference}` : name ? `${Participants.#ID_ADDRESS}${id}` : null;
      if (address === null) continue;
      const roles = Object.keys(person.roles ?? {}).filter(role => person.roles[role] === true);
      const common = {
        ...(name && { CN: name }), ...(Participants.KINDS[kind] && { CUTYPE: Participants.KINDS[kind] }),
        ...(Participants.STATUSES[person.participationStatus] && { PARTSTAT: Participants.STATUSES[person.participationStatus] }),
        ...(person.expectReply === true && { RSVP: 'TRUE' }), ...(reference !== undefined && { 'X-PIM-CONTACT': reference })
      };
      if (roles.includes('owner')) lines.push(Ics.property('ORGANIZER', address, common));
      if (!roles.includes('owner') || roles.some(role => Participants.ROLES.some(known => known.when === role) || role === 'attendee')) {
        const role = Participants.ROLES.find(known => known.when === null || roles.includes(known.when));
        lines.push(Ics.property('ATTENDEE', address, { ...(role && role.when !== null && { ROLE: role.role }), ...common }));
      }
    }
    return lines;
  }

  /**
   * @param {Ics.Component} component A `VEVENT`
   * @returns {Record<string, any> | undefined} The `participants`, by id: that of its `urn:pim:participant:` address if it has one, `p1`, `p2`... in order if not
   */
  static read(component) {
    /** @type {Map<string, Record<string, any>>} */
    const people = new Map();
    for (const line of component.properties.filter(property => property.name === 'ORGANIZER' || property.name === 'ATTENDEE')) {
      const address = line.value.trim();
      if (address === '') continue;
      const key = address.toLowerCase();
      const person = people.get(key) ?? { '@type': 'Participant', roles: {} };
      people.set(key, person);
      const reference = line.params['X-PIM-CONTACT'] ?? (address.startsWith(ContactReference.PREFIX) ? address.slice(ContactReference.PREFIX.length) : undefined);
      if (line.params.CN) person.name ??= line.params.CN;
      if (/^mailto:/i.test(address)) person.email ??= address.slice(7);
      else if (address.startsWith(Participants.#ID_ADDRESS)) person['@id'] = address.slice(Participants.#ID_ADDRESS.length);
      const kind = Object.keys(Participants.KINDS).find(name => Participants.KINDS[name] === line.params.CUTYPE?.toUpperCase());
      if (kind) person.kind = kind;
      const status = Object.keys(Participants.STATUSES).find(name => Participants.STATUSES[name] === line.params.PARTSTAT?.toUpperCase());
      if (status) person.participationStatus = status;
      if (line.params.RSVP?.toUpperCase() === 'TRUE') person.expectReply = true;
      if (reference) person.links = { k1: ContactReference.link(reference) };
      if (line.name === 'ORGANIZER') person.roles.owner = true;
      else Object.assign(person.roles, (Participants.ROLES.find(known => known.role === (line.params.ROLE ?? 'REQ-PARTICIPANT').toUpperCase()) ?? Participants.ROLES[3]).gives);
    }
    if (!people.size) return undefined;
    /** @type {Record<string, any>} */
    const participants = {};
    for (const person of people.values()) {
      const { '@id': given, ...rest } = person;
      participants[given && !Object.hasOwn(participants, given) ? given : `p${Object.keys(participants).length + 1}`] = rest;
    }
    return participants;
  }
}
