// @ts-check

import { Ics } from './Ics.js';

/**
 * The `links` of an event against `URL` and `ATTACH`: the link with `rel: "alternate"` is the `URL` of the event (iCalendar has one), and any other is an `ATTACH` with its `contentType` as `FMTTYPE`.
 * Reading does the same the other way, `URL` first. What is lost: the `rel` of an attachment, a `title`, a `size`, a `display`, and the ids of the links (a file gives `k1`, `k2`...).
 */
export class Links {
  /**
   * @param {Record<string, any>} event
   * @returns {Ics.Property[]} `URL` for the first link that is `alternate`, `ATTACH` for the others
   */
  static write(event) {
    /** @type {Ics.Property[]} */
    const lines = [];
    for (const link of Object.values(event.links ?? {})) {
      if (typeof link?.href !== 'string' || link.href === '') continue;
      if (link.rel === 'alternate' && !lines.some(line => line.name === 'URL')) lines.unshift(Ics.property('URL', link.href));
      else lines.push(Ics.property('ATTACH', link.href, { VALUE: 'URI', ...(link.contentType && { FMTTYPE: link.contentType }) }));
    }
    return lines;
  }

  /**
   * @param {Ics.Component} component A `VEVENT`
   * @returns {Record<string, any> | undefined} The `links`, by the id `k1`, `k2`...; the attachments that are not a URI (`VALUE=BINARY`) are not read
   */
  static read(component) {
    const links = [
      ...Ics.all(component, 'URL').map(line => ({ '@type': 'Link', href: line.value.trim(), rel: 'alternate' })),
      ...Ics.all(component, 'ATTACH').filter(line => line.params.VALUE?.toUpperCase() !== 'BINARY' && line.params.ENCODING === undefined)
        .map(line => ({ '@type': 'Link', href: line.value.trim(), ...(line.params.FMTTYPE && { contentType: line.params.FMTTYPE }) }))
    ].filter(link => link.href !== '');
    return links.length ? Object.fromEntries(links.map((link, index) => [`k${index + 1}`, link])) : undefined;
  }
}
