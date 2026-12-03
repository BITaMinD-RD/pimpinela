"""The reference from an event to an entry of `contacts` (`MODEL.md` 2.7): a JSCalendar `Link` with `rel: "describedby"`, the media type of a JSContact card and an `href`
`urn:pim:contacts:<entryId>`, inside the `links` of a `Location` or of a `Participant`. The entry is the authority; nothing here looks it up."""

PREFIX = "urn:pim:contacts:"
CONTENT_TYPE = "application/jscontact+json"


def _values(places):
    return list(places.values()) if isinstance(places, dict) else list(places) if isinstance(places, list) else []


class ContactReference:
    PREFIX = PREFIX
    CONTENT_TYPE = CONTENT_TYPE

    @staticmethod
    def link(entry_id):
        """The link that says "this is described by that entry"."""
        return {"@type": "Link", "href": f"{PREFIX}{entry_id}", "rel": "describedby", "contentType": CONTENT_TYPE}

    @staticmethod
    def ids_of(place):
        """`place`: a `Location` or a `Participant`. The ids of the entries it refers to (none if it only has a name and coordinates)."""
        links = _values(place.get("links") if isinstance(place, dict) else None)
        return [link["href"][len(PREFIX):] for link in links if isinstance(link, dict) and link.get("rel") == "describedby" and isinstance(link.get("href"), str) and link["href"].startswith(PREFIX)]

    @staticmethod
    def includes(places, entry_id):
        """`places`: the `locations` or `participants` of an event (a map), or the `events.route` (a list). Whether any of them refers to that entry."""
        return any(entry_id in ContactReference.ids_of(place) for place in _values(places))
