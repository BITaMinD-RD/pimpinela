# Rosetta: the contacts contract compared with JMAP and JSContact

Design note, dated 2026-11-15. It compares the contract we want for `pimpinela-contacts` (the contacts module that today is
`js/contacts`, meant to sit on top of files, SQL, CardDAV, LDAP, Odoo or Microsoft 365) with the standards that already exist:

- **JMAP for Contacts**, RFC 9610 (December 2024), on top of **JMAP**, RFC 8620: the protocol, that is, how to ask.
- **JSContact**, RFC 9553 (May 2024), and its conversion to and from vCard, RFC 9555: the model, that is, what a card is.
- **JMAP Sharing**, RFC 9670: who asks and what they may do.

It changes no code. It is for deciding before writing. The model as it is built today is described in [`MODEL.md`](MODEL.md);
this note is the comparison that led to it plus a short record of the decisions, and where they differ, `MODEL.md` and the code win.
Open points are only in `MODEL.md`, section 9. The HTTP envelope is in
[`core/spec/WIRE.md`](../../core/spec/WIRE.md).

## In one sentence

The **contract** (how to ask) is already invented and fits almost point by point: it is better to copy the shape of JMAP than to
invent another. The **model** (what a card is) fits only half way: JSContact works as an exchange format, but it lacks exactly
what makes `js/contacts` different, which is memberships with a role, sources, and being several things at once.

## 1. The contract, point by point

The seven points are the ones that came out of the discussion; a point that only partly fits is split into rows.

- **Fits**: JMAP already defines it and there is nothing to invent.
- **Does not fit** (in bold): JMAP has nothing for it, or says something else.
- *Extends* (in italics): what Rosetta adds on top, under its own name, so that a plain JMAP client is not broken by it.

| # | What we want | What JMAP has | Verdict | What Rosetta adds |
|---|---|---|---|---|
| 1 | Read an entry by id | `ContactCard/get` with `ids`; `properties` chooses which fields come back; what does not exist comes back in `notFound` | Fits | |
| 2a | Search by kind, text, name, email, phone, address, combined, with a limit | `ContactCard/query`: those filters, `AND`/`OR`/`NOT`; `limit`, `position`, `anchor`; returns ids | Fits | |
| 2b | **One entry of several kinds at once** (a company that is also a site) | `kind` is a single value | **Does not fit** | *`roles` (a list) and the `role` condition; `kind` is still answered, through `KIND_OF_ROLE`* |
| 2c | **Search by id in another system** ("the entry whose id in Odoo is 373") | Nothing | **Does not fit** | *`source` condition: `{provider, ref}`* |
| 2d | **Search by proximity** ("sites within 500 m") | Nothing geographic | **Does not fit** | *`near` condition: `{lat, lon, meters}`* |
| 3a | Create, change as a per-field patch, remove, reject if something changed | `ContactCard/set`: `create`, `update` as a patch, `destroy`, `ifInState` | Fits | |
| 3b | **The client may bring the id of what it creates** | The key of `create` is provisional and the object carries no `id` | **Does not fit** (a conscious difference) | *Optional `clientId`: a store MAY accept the `id`; whoever creates always uses the one in `created`* |
| 3c | **A version per entry** (CardDAV ETag, Odoo `write_date`) | The state belongs to the whole collection | **Does not fit** | Not built: the adapter would say which granularity it has (below) |
| 4a | Which groups X belongs to; what an engine cannot do, declared | `hasMember`; `unsupportedFilter`, `unsupportedSort`, capabilities per account | Fits | |
| 4b | **Relations with a role and a position**, asked from either side | `members` only lists `uid`s in a `group` card, with no role or order | **Does not fit** | *`Membership` as a type of its own with the same four verbs; `roleName` condition* |
| 4c | **Through the whole chain of groups** ("every group Ana is in, going up") | Nothing | **Does not fit** | *`memberDeep` and `memberOfDeep` conditions* |
| 5 | Report what changed, by id | `ContactCard/changes` since a state; `cannotCalculateChanges` makes the client reread everything | Fits | |
| 6a | Each object written whole or not at all | "Each creation, modification or deletion of an object is an atomic unit" | Fits | |
| 6b | **Several collections written together** (an entry and its memberships) | No transaction over the request | **Does not fit** | Not built ([`MODEL.md`](MODEL.md), section 9) |
| 7a | Know who asks; tell "does not exist" from "you are not allowed" when writing | `Principal`; rights per address book; `notFound` and `forbidden` are different errors | Fits | Not built yet: there are no address books |
| 7b | **Rights per entry or per field** | Only per address book | **Does not fit** | Not built, and only if really needed |
| 7c | **Reading what you may not see** | The RFCs leave it undefined | **Does not fit** | *Decided: it answers as if it did not exist* |

The conditions marked *Extends* are in `Conditions.js`; [`MODEL.md`](MODEL.md), section 3, describes them as built.

### The caveat on point 3c (version)

In JMAP the version belongs to **the whole collection**, not to each card: `ifInState` fails if *any* contact changed. What makes up
for it is that a change is a per-field patch, so two people touching different fields of the same card do not step on each other.

The other engines do it the other way round: CardDAV gives one version per card (ETag) and Odoo a date per record (`write_date`),
but they write the whole card. The contract has to allow both forms: the adapter says which granularity it has.

### Point 7 (permissions), in more detail

- Sharing is a map on the address book: with whom and with which rights (`shareWith`). Nobody can grant a right they do not have.
- When **reading**, the RFCs do not say what happens with a card that exists and that you may not see: neither whether it goes to
  `notFound` nor whether it is an error. That is exactly the distinction we ask for, and it is left undefined. The usual security
  answer is "it does not exist", so as not to reveal that it is there.

## 2. The model: an entry of ours against a JSContact card

The model as built is in [`MODEL.md`](MODEL.md), section 2; this table only compares it with JSContact.

| Ours (`OrganizationsEntry`) | JSContact (`Card`) | Verdict |
|---|---|---|
| `id` | `uid` (the same in every system) and, in JMAP, also a server `id` | Fits: ours is the `uid`, and each server's id goes in `sources` |
| `roles`: person, organization, team, site, and several at once | `kind`: `individual`, `org`, `group`, `location`, `device`, `application`; only one | Does not quite fit: several at once does not exist |
| `name` + `familyName` | `name` with components (`given`, `surname`...) or `full` | Fits |
| `telephone`, `email`, `url`: lists of `{value, type}`, the first is the main one | `phones`, `emails`, `links`: maps with `contexts` (`work`, `private`) and `pref` (1 = preferred) | Fits; the shape changes (ordered list against map with preference) |
| `address` with the schema.org parts | `addresses` with components (`locality`, `postcode`, `region`...) or `full` | Fits |
| `lat`, `lon` (numbers) | `addresses[].coordinates`, a text `geo:41.5,2.1` | Fits; the coordinates belong to an address, not to the card |
| `additionalProperty`: field = value; `keywords` | `keywords` exists; the rest are vendor properties | Half way |
| `color` | Does not exist | Vendor property |
| `sources`: what each provider said, with its id there | Does not exist. The closest is `directories` (an address inside a directory) | **Does not fit**: it is the most ours |
| `Membership`: member, group, `roleName`, `position` | `members` (only in `group` cards: a list of `uid`, with no role or order); `organizations` and `titles` (the name of the company and of the post, as text, not as a reference); `relatedTo` (friend, child, colleague...; there is no "member of") | **Does not fit**: there is no standard way to say "X is a member of Y with role Z" |
| Inheritance upwards (`valueUp`: Sales' phone is the company's) | Does not exist | It is behaviour, not data: it stays on our side |
| Creation and change dates | `created`, `updated` | We do not carry them; we should |
| Languages | `localizations`: patches per language | We do not carry it; not needed now |

### How JSContact is extended

What is not in the standard is named with your own domain in front: `example.com:sources`. Whoever does not understand it **must
keep it**, not delete it or reject it. With vCard something similar happens: what has no place travels in `vCardProps`. So
`sources`, `color` and the roles can go inside a standard card without breaking anyone.

You need a domain that you control for that prefix. It is a pending decision.

## 3. What the standard has and we do not

- **Address books** (`AddressBook`): a card is in one or several. Today we have a single collection. It is where permissions
  hang, so the server application needs them (open: [`MODEL.md`](MODEL.md), section 9).
- **Limits and capabilities declared** per account (open: same section).

Done since this note was first written: per-field patches (`Patch.js`), pagination of searches (`position`, `anchor`, `limit`,
`total`), and the state of the collection with `changes` (`MODEL.md`, section 3).

## 4. What we have and the standard does not

- **Memberships with role and position**, stored once and read in both directions.
- **Sources**: where each piece of data came from and with which id. It is the basis for syncing without duplicating.
- **One entry with several roles.**
- **A deletion policy**, passed by each application as data: what happens to what is inside an entry (block, detach, cascade, ask), and what the pin and the application's own keep protect (`DeletionPolicy`, `Deletion`, `References`).

The first two are exactly what a syncer between Thunderbird, Odoo and Microsoft 365 needs. It is the module's own value.

## 5. Proposal

1. **Copy the JMAP verbs** as the contract: `get`, `query`, `set`, `changes`, with the same argument and error names
   (`notFound`, `forbidden`, `stateMismatch`, `unsupportedFilter`, `cannotCalculateChanges`). There is no need to speak JMAP over
   the network: it is the shape of the interface in JavaScript and in Python. The day there is a JMAP server, its adapter is
   almost empty.
2. **Memberships as one more type** with the same four verbs (`Membership/get`, `Membership/query`...). JMAP is designed for
   adding types; there is no need to force them inside the card.
3. **JSContact as an exchange format**, not as a way of storing. The entry stays ours inside; there is a translation to JSContact
   and another from it, just as today there is one with vCard. What is ours travels with a vendor prefix.
4. **Three filters of our own** that the standard lacks: by id in another system, by role and by proximity. An adapter that
   cannot do one answers `unsupportedFilter` and the core does it in memory, or says so.
5. **Permissions per address book first**, like the standard. Per card and per field later, and only if really needed.
6. **Reading what you may not see answers "does not exist"**, and the contract says so in writing, because the standard does not.

## 6. Decisions

Each line is a decision, its date and where it lives now. Open decisions are in [`MODEL.md`](MODEL.md), section 9.

- **JMAP verbs as they are, not only inspired by them** (2026-11-15): "if it is already invented, better to use it". The verbs, their
  arguments and errors: [MODEL.md section 3](MODEL.md#3-the-store-contract). JSContact translation: [section 2.4](MODEL.md#24-relation-to-jscontact-and-vcard).
- **One id plus sources** (2026-11-15): the entry's `id` plays JSContact's `uid`; the id each system gives it is a source
  `{provider, ref}`. [MODEL.md section 2.3](MODEL.md#23-sources).
- **A team is a `group`, its organization the `org`** (2026-11-15); a person is `individual`, a site `location`.
  [MODEL.md section 2.4](MODEL.md#24-relation-to-jscontact-and-vcard).
- **The id of a `create`** (2026-11-15): a store may accept the id the object carries (a conscious difference from RFC 8620); the caller
  always uses the id that comes back in `created`; cases that need it are `optional: clientId`.
  [MODEL.md section 3.1](MODEL.md#31-the-four-verbs).
- **Users** (2026-11-15): a user is a `person` with the role `user` and the SCIM fields `userName` and `active`; no secret in the
  entry. [MODEL.md section 2.1](MODEL.md#21-entries-one-collection-several-roles), editor in [section 4](MODEL.md#4-editors-without-ui).
- **Hierarchical groups** (2026-11-15): `memberDeep` and `memberOfDeep` ask the whole chain in one query.
  [MODEL.md section 2.2](MODEL.md#22-membership).
- **Duplicates** (2026-11-17): a plugin that proposes; only the same source and identical entries merge by themselves.
  [MODEL.md section 6](MODEL.md#6-duplicates).
- **Three kinds of plugin** (2026-11-15): those that store, those that translate a card and those that bring data, not forced into one
  interface; the contract is data (the compliance cases), not code in a language.
  [MODEL.md section 1](MODEL.md#1-what-rosetta-is-and-what-it-is-not).
- **The directory split** (2026-11-15): checking the password is not Rosetta's; which users exist and in which groups is; what each
  group may do belongs to each application. [MODEL.md sections 1 and 8](MODEL.md#8-responsibilities).

## 7. What has been read and what has not

Read in full: RFC 9610, RFC 9670 and RFC 9555. Of RFC 8620, the sections on the methods (`get`, `set`, `changes`, `query`,
`copy`) and the errors; **not** section 7 (live notifications), which is only summarised here. Of RFC 9553, up to section 3.5.2;
not the IANA registries nor the security section.

It has not been checked which servers implement JMAP for Contacts today (the RFCs name none), nor how each real engine (CardDAV,
LDAP, Odoo, Microsoft Graph) behaves against these four verbs: that is the next step, and the documentation of each will have to be
read before writing its adapter.
