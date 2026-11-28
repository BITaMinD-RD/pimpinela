// @ts-check

/**
 * The reference from an event to an entry of `contacts` (`MODEL.md` 2.7): a JSCalendar `Link` with `rel: "describedby"`, the media type of a JSContact card and an `href`
 * `urn:pim:contacts:<entryId>`, inside the `links` of a `Location` or of a `Participant`. The entry is the authority; nothing here looks it up.
 */
export class ContactReference {
  static PREFIX = 'urn:pim:contacts:';
  static CONTENT_TYPE = 'application/jscontact+json';

  /**
   * @param {string} entryId
   * @returns {Record<string, any>} The link that says "this is described by that entry"
   */
  static link(entryId) {
    return { '@type': 'Link', href: `${ContactReference.PREFIX}${entryId}`, rel: 'describedby', contentType: ContactReference.CONTENT_TYPE };
  }

  /**
   * @param {any} place A `Location` or a `Participant`
   * @returns {string[]} The ids of the entries it refers to (none if it only has a name and coordinates)
   */
  static idsOf(place) {
    return Object.values(place?.links ?? {})
      .filter((/** @type {any} */ link) => link?.rel === 'describedby' && typeof link.href === 'string' && link.href.startsWith(ContactReference.PREFIX))
      .map((/** @type {any} */ link) => link.href.slice(ContactReference.PREFIX.length));
  }

  /**
   * @param {any[] | Record<string, any> | undefined} places The `locations` or `participants` of an event (a map), or the `events.route` (a list)
   * @param {string} entryId
   * @returns {boolean} Whether any of them refers to that entry
   */
  static includes(places, entryId) {
    return Object.values(places ?? {}).some(place => ContactReference.idsOf(place).includes(entryId));
  }
}
