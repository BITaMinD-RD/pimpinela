# Rosetta by example

Start here. One small case, followed from the first entry to the JSContact card, with the real JSON that goes in and comes out at
every step. The company is invented: **Acme**, its department **Sales**, **Ana** who manages it, and **North Depot**, which is
both an organization and a place on the map. The details of each idea are in [`MODEL.md`](MODEL.md); each step links to its section.

**This document is tested.** Every JSON block below is compared, by `js/contacts/test/Example.test.js`, with what the code
really answers: the input data is [`example/data.json`](example/data.json) and the answers are
[`example/answers.json`](example/answers.json). If the code changes and this page does not, that test fails.

**States.** A *state* is an opaque string that a store gives to say "the list is like this now" (see
[`MODEL.md`, 3.2](MODEL.md#32-state)). Its real value is a hash and means nothing to the reader, so here it is written as a
placeholder, `"<state-1>"`, `"<state-2>"`... in order of appearance. The same placeholder is the same string; a different one, a
different string. A client only compares them and sends them back.

Every call below is a call of the store contract (`get`, `query`, `set`, `changes`, [`MODEL.md`, 3.1](MODEL.md#31-the-four-verbs)). The
test uses two stores over the same data, one of `entries` and one of `memberships` (`MasterStore.of(repo, kind)`, see
[3.4](MODEL.md#34-the-port-an-application-implements)):

```js
const entries = MasterStore.of(repo, 'entries');
const memberships = MasterStore.of(repo, 'memberships');
```

## 1. Entries

There is one collection of entries; what each one *is* comes from its `roles`, and it may have several
([`MODEL.md`, 2.1](MODEL.md#21-entries-one-collection-several-roles)). Four entries:

The company, a plain organization:

<!-- json: data.entries.0 -->
```json
{ "id": "acme", "roles": ["organization"], "name": "Acme" }
```

Its department, a team:

<!-- json: data.entries.1 -->
```json
{ "id": "sales", "roles": ["team"], "name": "Sales" }
```

Ana, a person. Her phone and email are lists of `{value, type}`, and she came from Odoo, where she is `373` (step 3):

<!-- json: data.entries.2 -->
```json
{
  "id": "ana",
  "roles": ["person"],
  "name": "Ana",
  "familyName": "Vega",
  "telephone": [{ "value": "+1 555 0101", "type": "work" }],
  "email": [{ "value": "ana.vega@acme.example", "type": "work" }],
  "sources": [{ "provider": "odoo", "ref": "373", "name": "Ana Vega" }]
}
```

North Depot has two roles at once, an organization and a site, so it has coordinates (a site needs `lat` and `lon`):

<!-- json: data.entries.3 -->
```json
{ "id": "north-depot", "roles": ["organization", "site"], "name": "North Depot", "lat": 10, "lon": 20 }
```

## 2. Memberships

Who is in what is not a field of the entry: it is another collection, one row per fact, stored once from the member to its group
([`MODEL.md`, 2.2](MODEL.md#22-membership)). Three rows say everything:

- `m1`: Ana is in Sales, with the role `manager` (`roleName` is free text of the application);
- `m2`: Sales hangs from Acme (a team is a member of its organization, so groups nest);
- `m3`: North Depot is placed in Acme.

<!-- json: data.memberships -->
```json
[
  { "id": "m1", "member": "ana", "memberOf": "sales", "roleName": "manager", "position": 1 },
  { "id": "m2", "member": "sales", "memberOf": "acme", "position": 1 },
  { "id": "m3", "member": "north-depot", "memberOf": "acme", "position": 2 }
]
```

## 3. Sources

Each entry remembers where it came from, so a syncer can recognize it later instead of duplicating it
([`MODEL.md`, 2.3](MODEL.md#23-sources)). Ana came from Odoo; now a syncer finds her in a CardDAV address book too. It does not
create a second Ana: it adds a source to the same entry, through the editor (`EntryEditor.save`, the value `source`):

<!-- json: answers.sources.args -->
```json
{ "source": { "provider": "carddav", "ref": "/books/main/ana.vcf", "name": "Ana Vega" } }
```

One entry, two sources. What each provider said is kept as it was said:

<!-- json: answers.sources.answer.sources -->
```json
[
  { "provider": "odoo", "ref": "373", "name": "Ana Vega" },
  { "provider": "carddav", "ref": "/books/main/ana.vcf", "name": "Ana Vega" }
]
```

`Sources.refsOf(ana)` gives the id in each provider:

<!-- json: answers.sources.refs -->
```json
{ "odoo": "373", "carddav": "/books/main/ana.vcf" }
```

## 4. Queries

`query` answers only ids; the objects come from `get`. What can be asked is a table of conditions
([`MODEL.md`, 3.1](MODEL.md#31-the-four-verbs)).

### Every group Ana is in, going up: `memberDeep`

`memberDeep: id` takes the memberships of `id` and of every group it is in, all the way up. Ana is in Sales and Sales in Acme, so
two rows; North Depot is not above her, so it is not here.

`memberships.query(args)`:

<!-- json: answers.memberDeep.query.args -->
```json
{ "filter": { "memberDeep": "ana" } }
```
<!-- json: answers.memberDeep.query.answer -->
```json
{ "queryState": "<state-1>", "canCalculateChanges": false, "position": 0, "ids": ["m1", "m2"] }
```

`memberships.get(args)`, to read who they point to (the groups are the `memberOf`):

<!-- json: answers.memberDeep.get.args -->
```json
{ "ids": ["m1", "m2"], "properties": ["member", "memberOf"] }
```
<!-- json: answers.memberDeep.get.answer -->
```json
{
  "state": "<state-1>",
  "list": [
    { "id": "m1", "member": "ana", "memberOf": "sales" },
    { "id": "m2", "member": "sales", "memberOf": "acme" }
  ],
  "notFound": []
}
```

### Who is Odoo 373: `source`

The question a syncer asks most, and the one JMAP does not have: "the entry whose id in this provider is this".

`entries.query(args)`:

<!-- json: answers.source.query.args -->
```json
{ "filter": { "source": { "provider": "odoo", "ref": "373" } } }
```
<!-- json: answers.source.query.answer -->
```json
{ "queryState": "<state-2>", "canCalculateChanges": false, "position": 0, "ids": ["ana"] }
```

`entries.get(args)`:

<!-- json: answers.source.get.args -->
```json
{ "ids": ["ana"], "properties": ["name", "familyName", "sources"] }
```
<!-- json: answers.source.get.answer -->
```json
{
  "state": "<state-2>",
  "list": [
    {
      "id": "ana",
      "name": "Ana",
      "familyName": "Vega",
      "sources": [
        { "provider": "odoo", "ref": "373", "name": "Ana Vega" },
        { "provider": "carddav", "ref": "/books/main/ana.vcf", "name": "Ana Vega" }
      ]
    }
  ],
  "notFound": []
}
```

Asking for the provider without `ref` (`{"source": {"provider": "carddav"}}`) finds everything that provider knows.

### Sites within 500 m: `near`

`near` takes a point and a distance in meters and finds the entries that say where they are and are that close. Acme says
nothing, so it never matches. The point below is about 33 m from North Depot:

`entries.query(args)`:

<!-- json: answers.near.close.args -->
```json
{ "filter": { "near": { "lat": 10.0003, "lon": 20, "meters": 500 } } }
```
<!-- json: answers.near.close.answer -->
```json
{ "queryState": "<state-2>", "canCalculateChanges": false, "position": 0, "ids": ["north-depot"] }
```

From a point about 5.5 km away there is nothing:

<!-- json: answers.near.far.args -->
```json
{ "filter": { "near": { "lat": 10.05, "lon": 20, "meters": 500 } } }
```
<!-- json: answers.near.far.answer -->
```json
{ "queryState": "<state-2>", "canCalculateChanges": false, "position": 0, "ids": [] }
```

### Who has the role manager in Sales: `roleName`

Conditions combine with `AND`, `OR` and `NOT`. The members of a group are the rows with that `memberOf`.

`memberships.query(args)`:

<!-- json: answers.roleName.query.args -->
```json
{
  "filter": {
    "operator": "AND",
    "conditions": [{ "memberOf": "sales" }, { "roleName": "manager" }]
  }
}
```
<!-- json: answers.roleName.query.answer -->
```json
{ "queryState": "<state-1>", "canCalculateChanges": false, "position": 0, "ids": ["m1"] }
```

`memberships.get(args)`:

<!-- json: answers.roleName.get.args -->
```json
{ "ids": ["m1"], "properties": ["member", "roleName"] }
```
<!-- json: answers.roleName.get.answer -->
```json
{ "state": "<state-1>", "list": [{ "id": "m1", "member": "ana", "roleName": "manager" }], "notFound": [] }
```

## 5. Writing

An update is a patch by field: the keys are paths with `/` and the value is what remains there (`null` removes the field). The
state belongs to the whole list, and `ifInState` says "only if the list is still as I read it"
([`MODEL.md`, 3.2 and 3.3](MODEL.md#33-the-write-with-ifinstate)).

Ana changes phone. The state `<state-2>` is the one the entries list had when it was read in step 4.

`entries.set(args)`:

<!-- json: answers.write.set.args -->
```json
{ "ifInState": "<state-2>", "update": { "ana": { "telephone/0/value": "+1 555 0102" } } }
```
<!-- json: answers.write.set.answer -->
```json
{
  "created": {},
  "updated": { "ana": null },
  "destroyed": [],
  "notCreated": {},
  "notUpdated": {},
  "notDestroyed": {},
  "oldState": "<state-2>",
  "newState": "<state-3>"
}
```

The list is now `<state-3>`. Someone who read it before and writes with the old state is refused. The call fails as a whole (it is
thrown as a `StoreError`; over the wire it is an `error` entry, see step 7) and nothing is written:

<!-- json: answers.write.stale -->
```json
{
  "args": { "ifInState": "<state-2>", "update": { "ana": { "telephone/0/value": "+1 555 0199" } } },
  "error": "stateMismatch"
}
```

The editors never show that error to the user: they write through `StoreWrite.change(store, change)`, which reads the list and its
state, lets `change` produce the list it wants, writes the difference with `ifInState`, and **on `stateMismatch` reads again and
runs `change` again on the new list** (up to `StoreWrite.TRIES`, 5). Here writer A adds Ana's profile page; between A's read and
A's write, writer B changes her email. This is every call the store saw, in order:

<!-- json: answers.write.retry.log -->
```json
[
  { "writer": "A", "call": "get", "state": "<state-3>" },
  {
    "writer": "B",
    "call": "set",
    "update": { "ana": { "email/0/value": "ana@acme.example" } },
    "newState": "<state-4>"
  },
  {
    "writer": "A",
    "call": "set",
    "ifInState": "<state-3>",
    "update": { "ana": { "url": [{ "value": "https://acme.example/people/ana", "type": "work" }] } },
    "error": "stateMismatch"
  },
  { "writer": "A", "call": "get", "state": "<state-4>" },
  {
    "writer": "A",
    "call": "set",
    "ifInState": "<state-4>",
    "update": { "ana": { "url": [{ "value": "https://acme.example/people/ana", "type": "work" }] } },
    "newState": "<state-5>"
  }
]
```

A's `change` ran twice (the second time on the list that has B's email), so neither write was lost. Ana now:

<!-- json: answers.write.retry.ana.answer -->
```json
{
  "state": "<state-5>",
  "list": [
    {
      "id": "ana",
      "telephone": [{ "value": "+1 555 0102", "type": "work" }],
      "email": [{ "value": "ana@acme.example", "type": "work" }],
      "url": [{ "value": "https://acme.example/people/ana", "type": "work" }]
    }
  ],
  "notFound": []
}
```

(That `get` asked for `properties: ["telephone", "email", "url"]`; `id` always comes.)

## 6. Deleting Sales

Deleting an entry is a **plan** first (`MasterEditor.plan`, which changes nothing) and then the delete (`remove`). What happens to
what is *inside* the deleted entry is the application's **policy**, given as data
([`MODEL.md`, section 5](MODEL.md#5-deleting-and-merging-the-policy-and-references)). The plan says:

- `goes`: what is deleted, the deepest first and the entry last;
- `detached`: what was inside and stays, with `why`;
- `pending`: what waits for someone to decide (`ask`); `blocked`: what prevents the delete;
- `relations`: how many membership rows go.

Each case below starts from the data of step 2, through an `EntryEditor` on the class `teams` with the policy passed to
`References` (`new EntryEditor(repo, 'teams', { links: new References(undefined, { policy }) })`).

### Policy `detach`

Delete the entry and its rows; what was inside stays, even left without a group. This is the library's default.

<!-- json: answers.delete.detach.policy -->
```json
{ "default": { "contents": "detach" } }
```

`editor.plan('sales')`: only Sales goes; Ana is let go of it. Nothing is pending or blocked. Two rows go (`m1`, hers, and `m2`, the
one that hung Sales from Acme).

<!-- json: answers.delete.detach.plan -->
```json
{
  "root": { "kind": "teams", "id": "sales" },
  "confirm": "once",
  "goes": [{ "kind": "teams", "id": "sales", "name": "Sales", "depth": 0 }],
  "detached": [{ "kind": "persons", "id": "ana", "name": "Ana", "from": "sales", "why": "detach" }],
  "blocked": [],
  "pending": [],
  "files": [],
  "relations": 2
}
```

`editor.remove('sales')` returns what it touched, and what is left is:

<!-- json: answers.delete.detach.summary -->
```json
{ "files": ["teams"], "memberships": 2 }
```
<!-- json: answers.delete.detach.left -->
```json
{ "entries": ["acme", "ana", "north-depot"], "memberships": ["m3"] }
```

### Policy `cascade`, with Ana pinned

`cascade` also takes what was *only* inside the deleted entry, and so on down. Here it is said for a team and the persons in it:

<!-- json: answers.delete.cascade.policy -->
```json
{ "except": [{ "from": "teams", "to": "persons", "contents": "cascade" }] }
```

Without a pin, the plan takes Ana too (the deepest first):

<!-- json: answers.delete.cascade.planUnpinned.goes -->
```json
[
  { "kind": "persons", "id": "ana", "name": "Ana", "depth": 1 },
  { "kind": "teams", "id": "sales", "name": "Sales", "depth": 0 }
]
```

Now somebody pins Ana, by hand (`editor.save('ana', { pinned: true })`). The pin is a free datum of the application, with a dot in
its name, and it is never set by the library:

<!-- json: answers.delete.cascade.pinned -->
```json
[{ "value": true, "type": "contacts.pinned" }]
```

The default says `pinned: "survives"`: a pinned entry is not taken along, only let go. The plan now keeps her and says why:

<!-- json: answers.delete.cascade.plan -->
```json
{
  "root": { "kind": "teams", "id": "sales" },
  "confirm": "once",
  "goes": [{ "kind": "teams", "id": "sales", "name": "Sales", "depth": 0 }],
  "detached": [{ "kind": "persons", "id": "ana", "name": "Ana", "from": "sales", "why": "pinned" }],
  "blocked": [],
  "pending": [],
  "files": [],
  "relations": 2
}
```

`remove('sales')` leaves the same entries as before. Had the rule said `contents: "ask"`, Ana would be in `pending` and the application
would call `plan` again with `decisions: { ana: true }` to take her.

<!-- json: answers.delete.cascade.left -->
```json
{ "entries": ["acme", "ana", "north-depot"], "memberships": ["m3"] }
```

Note that the delete is several writes (the rows, then each entry), each safe by itself but not atomic together
([`MODEL.md`, 5.2 and 9](MODEL.md#52-the-plan-and-the-delete-step-by-step)).

## 7. The same, over the wire

The four verbs travel as JMAP over HTTP, in JSON: one `POST` endpoint, a request of calls and a response with one answer per call
([`WIRE.md`](../../core/spec/WIRE.md)). A client is a `WireStore` (`new WireStore({ send: WireStore.http('/directory'), kind: 'entries', capability })`)
and the server side is `Wire.handle`, a pure function over the stores. The address (`/directory`) and the capability name
(`urn:pimpinela:contacts`, `core/spec/WIRE.md`) are declared by the application. The call of step 4, "who is Odoo 373":

```http
POST /directory HTTP/1.1
Content-Type: application/json
Accept: application/json
```
<!-- json: answers.wire.query.request -->
```json
{
  "using": ["urn:pimpinela:contacts"],
  "methodCalls": [
    ["entries/query", { "filter": { "source": { "provider": "odoo", "ref": "373" } } }, "0"]
  ]
}
```

The answer is a `200` with:

<!-- json: answers.wire.query.response -->
```json
{
  "methodResponses": [
    ["entries/query", { "queryState": "<state-5>", "canCalculateChanges": false, "position": 0, "ids": ["ana"] }, "0"]
  ]
}
```

`WireStore` sends one call per request, with the call id `"0"`; a hand-written request may carry several calls, which run in order
([`WIRE.md`](../../core/spec/WIRE.md#the-request)). The state is `<state-5>` because the list has changed since step 4.

The failed write of step 5 looks different here. A call that fails comes back as an `error` entry with the same call id, still a `200`;
`WireStore` throws it as the same `StoreError`:

<!-- json: answers.wire.stale.request -->
```json
{
  "using": ["urn:pimpinela:contacts"],
  "methodCalls": [
    ["entries/set", { "ifInState": "<state-2>", "update": { "ana": { "telephone/0/value": "+1 555 0199" } } }, "0"]
  ]
}
```
<!-- json: answers.wire.stale.response -->
```json
{ "methodResponses": [["error", { "type": "stateMismatch" }, "0"]] }
```

## 8. Ana as a JSContact card

JSContact (RFC 9553) is the exchange format, not the storage format: `JSContact` turns an entry into a card and back without losing
anything ([`MODEL.md`, 2.4](MODEL.md#24-relation-to-jscontact-and-vcard)). What the standard has goes where the standard puts it
(`kind`, `name`, `phones`, `emails`, `links`); what it does not have goes under the **vendor prefix**, a domain of the application
given when the converter is built (`new JSContact({ vendor: 'acme.example' })`). Ana's card, as she is after step 5:

<!-- json: answers.card.ana -->
```json
{
  "@type": "Card",
  "version": "1.0",
  "uid": "ana",
  "kind": "individual",
  "name": {
    "components": [
      { "kind": "given", "value": "Ana" },
      { "kind": "surname", "value": "Vega" }
    ]
  },
  "phones": { "p1": { "number": "+1 555 0102", "contexts": { "work": true } } },
  "emails": { "e1": { "address": "ana@acme.example", "contexts": { "work": true } } },
  "links": { "l1": { "uri": "https://acme.example/people/ana", "contexts": { "work": true } } },
  "acme.example:sources": [
    { "provider": "odoo", "ref": "373", "name": "Ana Vega" },
    { "provider": "carddav", "ref": "/books/main/ana.vcf", "name": "Ana Vega" }
  ]
}
```

The only Rosetta-only part is `acme.example:sources`: a reader that does not understand it must keep it, so the card returns to the
same entry. The memberships are not in the card (they are another type). North Depot shows more: its two roles do not fit in the
single `kind` (`org`), so they travel with the prefix, and its coordinates go in an address as a `geo:` URI:

<!-- json: answers.card.northDepot -->
```json
{
  "@type": "Card",
  "version": "1.0",
  "uid": "north-depot",
  "kind": "org",
  "acme.example:roles": ["organization", "site"],
  "name": { "full": "North Depot" },
  "addresses": { "a1": { "coordinates": "geo:10,20" } }
}
```

## Where to go next

- The model, the contract and who does what: [`MODEL.md`](MODEL.md). What is not done: its section 9.
- The envelope, errors and limits of the wire are [`core`'s](../../core/spec/WIRE.md); what is specific to contacts: [`WIRE.md`](WIRE.md).
- Why it is shaped like JMAP and JSContact: [`ROSETTA.md`](ROSETTA.md).
- The cases any store must pass: [`compliance/`](compliance/).
