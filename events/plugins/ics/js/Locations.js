// @ts-check

import { ContactReference } from 'pimpinela-events/ContactReference.js';
import { Ics } from './Ics.js';

/**
 * Where an event is, in the file: the first of its `locations` as `LOCATION` and `GEO` (RFC 5545 has one of each), and its `virtualLocations` as `CONFERENCE` (RFC 7986).
 *
 * A location that refers to an entry of contacts (`MODEL.md` 2.7) is written with what the entry says **now**: the caller gives `resolve`, a function from the id of the entry to
 * `{name, geo: {lat, lon}}` (or nothing), and its name and coordinates win over the copy in the `Location`. The id goes in the parameter `X-PIM-CONTACT` of `LOCATION`, so that reading the file puts
 * the reference back; whoever does not know it ignores it.
 *
 * What is lost: the locations after the first, a name in several languages, a `relativeTo` or a time zone of a location, the `links` that are not a reference.
 */
export class Locations {
  /** The parameter that carries the id of an entry of contacts */
  static CONTACT_PARAM = 'X-PIM-CONTACT';

  /** The `FEATURE` values of `CONFERENCE` and the keys of `features` of a `VirtualLocation` */
  static FEATURES = ['audio', 'chat', 'feed', 'moderator', 'phone', 'screen', 'video'];

  /**
   * @param {unknown} uri A `geo:` URI (RFC 5870): `geo:41.38,2.12`
   * @returns {string | null} `41.38;2.12`, as `GEO` writes it
   */
  static #geoOf(uri) {
    const found = typeof uri === 'string' ? /^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/i.exec(uri) : null;
    return found ? `${found[1]};${found[2]}` : null;
  }

  /**
   * @param {Record<string, any>} event
   * @param {(id: string) => {name?: string, geo?: {lat: number, lon: number}} | null | undefined} [resolve]
   * @returns {Ics.Property[]} `LOCATION` and `GEO` of the first location, `CONFERENCE` of each virtual one
   */
  static write(event, resolve) {
    /** @type {Ics.Property[]} */
    const lines = [];
    const [place] = Object.values(event.locations ?? {});
    if (place) {
      const [id] = ContactReference.idsOf(place);
      const entry = id !== undefined && resolve ? resolve(id) : null;
      const name = entry?.name ?? place.name;
      const geo = entry?.geo ? `${entry.geo.lat};${entry.geo.lon}` : Locations.#geoOf(place.coordinates);
      if (typeof name === 'string' && name !== '') lines.push(Ics.property('LOCATION', Ics.escape(name), id === undefined ? {} : { [Locations.CONTACT_PARAM]: id }));
      if (geo) lines.push(Ics.property('GEO', geo));
    }
    for (const place of Object.values(event.virtualLocations ?? {})) {
      if (typeof place?.uri !== 'string') continue;
      const features = Locations.FEATURES.filter(feature => place.features?.[feature] === true).map(feature => feature.toUpperCase());
      lines.push(Ics.property('CONFERENCE', place.uri, { VALUE: 'URI', ...(features.length && { FEATURE: features.join(',') }), ...(place.name && { LABEL: place.name }) }));
    }
    return lines;
  }

  /**
   * @param {Ics.Component} component A `VEVENT`
   * @returns {{locations?: Record<string, any>, virtualLocations?: Record<string, any>}} What it says of where it is
   */
  static read(component) {
    /** @type {{locations?: Record<string, any>, virtualLocations?: Record<string, any>}} */
    const read = {};
    const [name, geo] = [Ics.first(component, 'LOCATION'), Ics.first(component, 'GEO')];
    const found = geo ? /^\s*(-?\d+(?:\.\d+)?)\s*;\s*(-?\d+(?:\.\d+)?)\s*$/.exec(geo.value) : null;
    if ((name && name.value !== '') || found) {
      read.locations = {
        l1: {
          '@type': 'Location', ...(name?.value && { name: Ics.unescape(name.value) }), ...(found && { coordinates: `geo:${found[1]},${found[2]}` }),
          ...(name?.params[Locations.CONTACT_PARAM] && { links: { k1: ContactReference.link(name.params[Locations.CONTACT_PARAM]) } })
        }
      };
    }
    const conferences = Ics.all(component, 'CONFERENCE').filter(line => line.value !== '');
    if (conferences.length) {
      read.virtualLocations = Object.fromEntries(conferences.map((line, index) => {
        const features = (line.params.FEATURE ?? '').split(',').map(feature => feature.trim().toLowerCase()).filter(feature => Locations.FEATURES.includes(feature));
        return [`v${index + 1}`, { '@type': 'VirtualLocation', uri: line.value, ...(line.params.LABEL && { name: line.params.LABEL }), ...(features.length && { features: Object.fromEntries(features.map(feature => [feature, true])) }) }];
      }));
    }
    return read;
  }
}
