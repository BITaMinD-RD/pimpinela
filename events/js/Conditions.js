// @ts-check

import { Filter } from 'pimpinela-core/Filter.js';
import { StoreError } from 'pimpinela-core/StoreError.js';
import { ContactReference } from './ContactReference.js';
import { Stretch } from './Stretch.js';

/**
 * What can be asked about an event and about a calendar when searching (`ListStore.query`), as data (`MODEL.md` 3.2): each condition by its name and what it checks. The
 * names JMAP Calendars has are the same here and mean the same (`uid`, `inCalendars`, `after`, `before`, `text`, `title`, `description`, `location`); the others are from here: `role`, `parent`,
 * `source`, `place`, `participant`. The fields that can be sorted by are data too (`EVENT_SORTS`, `CALENDAR_SORTS`); one that is not there is `unsupportedSort`.
 *
 * The conditions look at a **row** that `EventStore` makes of each event (or of each of its occurrences when they are expanded): the event as it is stored plus `@zone` (where its
 * zoneless times are read), `@span` (its place in time, `Times.span`), `@baseId` (the id of the event, when the row is an occurrence) and, for a recurring event that is not expanded,
 * `@recurring`. `after` and `before` are not here: the query joins them into `@stretch` (`Stretch`).
 */

/** @param {unknown} value @param {string} name @returns {string} */
const text = (value, name) => {
  if (typeof value !== 'string') throw new StoreError('invalidArguments', name);
  return value;
};

/** @param {any} row @returns {unknown[]} The names of the places of an event */
const placeNames = row => Object.values(row.locations ?? {}).map((/** @type {any} */ place) => place?.name);

/** @param {any} row @returns {unknown[]} The names of the participants of an event */
const participantNames = row => Object.values(row.participants ?? {}).map((/** @type {any} */ person) => person?.name);

/** @type {Filter.Conditions} */
export const EVENT_CONDITIONS = {
  // The `uid` of the event, or its id: the id of the event, not of the occurrence
  uid: (row, uid) => row.uid === uid || row['@baseId'] === uid,
  inCalendars: (row, ids) => {
    if (!Array.isArray(ids)) throw new StoreError('invalidArguments', 'inCalendars');
    return ids.some(id => row.calendarIds?.[id] === true);
  },
  [Stretch.CONDITION]: (row, bounds) => Stretch.matches(row, bounds),
  text: (row, query) => Filter.hasText([row.title, row.description, ...placeNames(row), ...participantNames(row)], text(query, 'text')),
  title: (row, query) => Filter.hasText([row.title], text(query, 'title')),
  description: (row, query) => Filter.hasText([row.description], text(query, 'description')),
  location: (row, query) => Filter.hasText(placeNames(row), text(query, 'location')),

  // From here
  role: (row, role) => row['events.role'] === role,
  // The kind of event, by the name of its schema.org type (`SportsEvent`, `SocialEvent`...)
  type: (row, type) => row['events.type'] === type,
  // The members of a group: `relatedTo` has the uid of the group with `relation.parent`
  parent: (row, uid) => Object.hasOwn(row.relatedTo ?? {}, uid) && row.relatedTo[uid]?.relation?.parent === true,
  // `{ provider, ref? }`: what that provider knows and, with `ref`, what has that id there
  source: (row, { provider, ref }) => (row['events.sources'] ?? []).some((/** @type {any} */ s) => s.provider === provider && (ref === undefined || String(s.ref) === String(ref))),
  // The id of an entry of contacts that a `Location` or an entry of the `events.route` refers to (`ContactReference`)
  place: (row, entryId) => ContactReference.includes(row.locations, entryId) || ContactReference.includes(row['events.route'], entryId),
  participant: (row, entryId) => ContactReference.includes(row.participants, entryId)
};

/** @type {readonly string[]} The fields of an event that can be sorted by: `start` is the instant it begins (the one it ends at, if that is all it has), and what has none, the floating ones, goes last in both directions */
export const EVENT_SORTS = ['start', 'uid', 'title', 'updated'];

/** @type {Record<string, string>} Where in a row the value of each sort is (the one of `start` is the number `EventStore` puts there) */
export const EVENT_SORT_FIELDS = { start: '@sort', uid: 'uid', title: 'title', updated: 'updated' };

/** @type {Filter.Conditions} */
export const CALENDAR_CONDITIONS = {
  uid: (calendar, id) => calendar.id === id,
  name: (calendar, query) => Filter.hasText([calendar.name], text(query, 'name')),
  isVisible: (calendar, yes) => (calendar.isVisible ?? true) === yes,
  source: (calendar, { provider, ref }) => (calendar.sources ?? []).some((/** @type {any} */ s) => s.provider === provider && (ref === undefined || String(s.ref) === String(ref)))
};

/** @type {readonly string[]} */
export const CALENDAR_SORTS = ['sortOrder', 'name'];
