# Rosetta: the contacts contract compared with JMAP and JSContact

Design note, dated 2026-11-15. It compares the contract we want for `contacts-rosetta` (the contacts module that today is
`js/contacts`, meant to sit on top of files, SQL, CardDAV, LDAP, Odoo or Microsoft 365) with the standards that already exist:

- **JMAP for Contacts**, RFC 9610 (December 2024), on top of **JMAP**, RFC 8620: the protocol, that is, how to ask.
- **JSContact**, RFC 9553 (May 2024), and its conversion to and from vCard, RFC 9555: the model, that is, what a card is.
- **JMAP Sharing**, RFC 9670: who asks and what they may do.

It changes no code. It is for deciding before writing. The model as it is built today is described in [`MODEL.md`](MODEL.md);
this note is the comparison that led to it, and where they differ, `MODEL.md` and the code win. The HTTP envelope is in
[`WIRE.md`](WIRE.md).

## In one sentence

The **contract** (how to ask) is already invented and fits almost point by point: it is better to copy the shape of JMAP than to
invent another. The **model** (what a card is) fits only half way: JSContact works as an exchange format, but it lacks exactly
what makes `js/contacts` different, which is memberships with a role, sources, and being several things at once.

## 1. The contract, point by point

The seven points are the ones that came out of the discussion. "Fits" means JMAP already defines it and there is nothing to invent.

| # | What we want | What JMAP has | Verdict |
|---|---|---|---|
| 1 | Read an entry by id | `ContactCard/get` with `ids`; `properties` chooses which fields come back; what does not exist comes back in `notFound` | Fits |
| 2 | Search by kind, text and relation, with a limit | `ContactCard/query`: filters `kind`, `text`, `name`, `email`, `phone`, `address`, `organization`, `note`, `hasMember`, dates; combined with `AND`/`OR`/`NOT`; `limit`, `position`, `anchor`; returns ids | Fits, with gaps (below) |
| 3 | Create (the server may choose the id), change with a version, remove | `ContactCard/set`: `create` with a provisional id that the server replaces with its own, `update` as a per-field patch, `destroy`; `ifInState` rejects if anything changed | Fits, with a caveat on the version (below) |
| 4 | Relations as a query; what an engine cannot do, declared | `hasMember` gives "which groups X belongs to"; the members of a group are read from its card. What is not supported is declared: errors `unsupportedFilter` and `unsupportedSort`, and a capabilities object per account | The mechanism fits; relations with a role do not exist |
| 5 | Report what changed, by id | `ContactCard/changes` since a state: `created`, `updated`, `destroyed`; if the server cannot compute it, `cannotCalculateChanges` and the client rereads everything | Fits: it is the same as what `ChangeFeed` gives (`added`, `changed`, `removed`) |
| 6 | Do not assume a transaction over several entries | "Each creation, modification or deletion of an object is an atomic unit": some may go in and others not, and none is left half done. There is no transaction over the whole request | Fits exactly |
| 7 | Permissions: know who is asking, and tell "does not exist" from "you are not allowed" | `Principal` is who asks. Rights are per address book: `mayRead`, `mayWrite`, `mayShare`, `mayDelete`. When writing, `notFound` and `forbidden` are different errors | Fits half way (below) |

### The gaps in point 2 (search)

JMAP has no filter for three things that we do in memory today:

- **By id in another system** ("the entry whose id in Odoo is 373"). Today it is `Sources.refsOf`. It is the query a syncer uses
  most, and it does not exist.
- **By role inside a group** ("the project managers of this team"). There is no role to filter on.
- **By proximity** ("sites within 500 m"). There is nothing geographic.

Also, `kind` is a single value, and one entry of ours can be a person and a site at the same time (`roles`).

### The caveat on point 3 (version)

In JMAP the version belongs to **the whole collection**, not to each card: `ifInState` fails if *any* contact changed. What makes up
for it is that a change is a per-field patch, so two people touching different fields of the same card do not step on each other.

The other engines do it the other way round: CardDAV gives one version per card (ETag) and Odoo a date per record (`write_date`),
but they write the whole card. The contract has to allow both forms: the adapter says which granularity it has.

### Point 7 (permissions), in more detail

- Rights are **per address book** (`AddressBook`), not per card or per field. What we noted ("per entry and maybe per field") goes
  beyond the standard.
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
  hang, so the server application needs them.
- **Per-field patches** when changing. Today `updateMaster` receives a function that changes the whole list.
- **Pagination** of searches (`position`, `anchor`, `limit`, `total`). Today the whole master is fetched: 61 calls to
  `getMaster` in our own code, 11 of them with `find` or `filter` on the same line.
- **State** of the collection as text, to ask "what changed since then". `ChangeFeed` reports live, but cannot answer someone
  who was offline.
- **Limits and capabilities declared** per account.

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

### Order of work that follows

1. Write the interface (the four verbs, for entries and for memberships) and the files adapter under it, without migrating
   anything stored.
2. Turn the 61 calls to `getMaster` into queries, starting with the 11 that already filter.
3. Entry ↔ JSContact translation, with round-trip tests.
4. Second adapter (the one that teaches most: CardDAV or Odoo), with the same contract tests as the files one.

## 6. Open decisions

1. ~~JMAP verbs as they are, or only inspired by them?~~ **Resolved (2026-11-15): as they are.** "If it is already invented, better
   to use it." First step done: `ListStore` (the four verbs over a list), `Filter`, `Patch`, `Conditions` and `StoreError`.
   Second step, done: `Repository.storeOf('entries')` gives that store over the same file and the same queue, and the
   application calls that used to bring a whole master to look for one thing now ask it. The libs' calls too (fourth step): their
   repository has `storeOf(kind)`, a class of entries is a part of the store (`ViewStore`) and any repository satisfies it with one
   line (`MasterStore.of`). What works on a whole master still reads it whole. Third step, done: `JSContact` translates an entry
   to a card and back without losing anything in either direction (what the card cannot say travels with the prefix; what the
   entry cannot say stays stored in it and comes back).
2. ~~One id or two?~~ **Resolved: it is already in `Sources`.** JSContact separates the `uid` (the same everywhere) from the `id` of
   each server. Here the entry's `id` plays the `uid`, and the id that each system gives it is a source:
   `{ provider: 'odoo', ref: '373' }`. Each adapter is one more provider. It works for any number of systems at once, which is
   more than the standard gives.
3. ~~What is a team in JSContact?~~ **Resolved (2026-11-15): a team is a `group` and the organization it hangs from is the `org`.**
   A person is `individual` and a site is `location` (`KIND_OF_ROLE`, in `Conditions.js`).
4. **The domain of the vendor prefix.** Still open, but no longer in the way: `JSContact` receives it when created (`vendor`) and
   has none set. It will be needed the day a card leaves home.
5. **Address books now, or when the server application arrives?** An application that only reads does not need them.

## 6b. What Rosetta is (decided 2026-11-15)

**Rosetta is almost only a contract.** Three small things, and the rest are plugins that live outside:

1. **The contract**: the four verbs, their answers and their errors.
2. **The model of an entry** and the format in which it travels (JSContact, with sources for the outside ids).
3. **The compliance tests**: what is handed to a plugin to find out whether it complies.

Plus a reference plugin (the list one: memory or files), to test with nothing installed.

**The contract does not belong to a language.** It is the interface and the exchange of data; whether underneath there is
JavaScript or Python does not matter. That is why the compliance tests have to be data (question and expected answer), not code
in one language.

**The id of a `create` (decided 2026-11-15, a conscious difference from RFC 8620).** In JMAP the key of `create` is a provisional id
that the server replaces with its own, and an object carries no `id`. Here a store MAY accept the `id` that the object carries (the
list store does, and what is created without an `id` gets one); one that has the ids of its engine (Odoo, LDAP) may ignore or reject
it. Nobody can count on it: whoever creates always uses the id that comes back in `created`. The compliance tests that need it
accepted are marked `optional: clientId`.

The tests already exist: `spec/compliance/cases.json` (the cases, as data), `spec/compliance/README.md` (how they are read, for
writing another reader in another language) and `Compliance.js` (the JavaScript reader, in `js/contacts/compliance/`, which
`js/contacts/test/Compliance.test.js` runs against `ListStore`, `MasterStore` and `ViewStore`).

**The user (2026-11-15).** A person who can log in somewhere is an entry with one more role, `user` (the class `users`), and two
fields named after SCIM (RFC 7643): `userName` (required, unique among users ignoring case and spaces) and `active` (active if not
said). It is always also `person`, and without the `user` role the entry keeps neither of the two. There is no password or anything
secret in the entry, and it is not exported to vCard; in JSContact they travel with the prefix of whoever uses it, since the
standard has no property for this system's own account (`onlineServices` is for those of other systems).

**The user editor (2026-11-15).** It exists in the users screen of whoever uses the library, and it is not a new editor: it joins
the `EntryEditor` of the class `users`, the groups of `MembersView` and a line with the real groups (`memberDeep`). The password
is not part of this model: the screen only offers to change it if the application gives it a port `passwords.set(userId, password)`,
and the password is an argument of that call, without going through any editor or store.

**Groups are hierarchical (2026-11-15).** Ana is in Sales and Sales in Tomatoes Inc.; the memberships say it once each, from the
member to its group. The contract asks it in ONE query, through the whole chain, so that a plugin with an engine (LDAP, SQL) answers
with its own and the list one does it by walking the list: `memberDeep: id` (those of `id` and those of each group it is in,
going up all levels: "in which groups is Ana, going through all of them?") and `memberOfDeep: id` (those that go into `id` and into
everything that hangs from it: "everything in the company"). They do not follow memberships that only say what something takes
part in (`isLoose`), a cycle does not repeat them, and `MembershipEditor` does not let one be closed. They are conditions that look
at the whole list (`Filter.Whole`); the walk is in `Membership.reach`.

**Duplicates (2026-11-17).** Looking for repeated entries is a plugin (`Duplicates`, in `js/contacts/`): it reads entries and
memberships and proposes groups; merging them is the `merge` of the editor that already existed, and the contract does not
change. Only two things merge by themselves: the same source (equal `provider` and `ref`) and what is identical in everything,
memberships included (as sets of group and role, not counting ids, `pref` or `position`). Everything else (same name, same
phone or email) is proposed and a person decides: the same name is never enough. No Python version for now.

**Three faces of the same entries:**

| Face | What it asks for | State |
|---|---|---|
| The card (vCard, mail contacts) | The model and the translators | Done |
| The structure (groups, organizations, who is where) | The memberships, queryable | Done in the model; through the contract, half way |
| The directory (LDAP: users, groups, permissions) | Accounts, groups and permissions | Not started |

**Three kinds of plugin**, which are not forced into a single interface:

- those that **store** (files, SQL, CardDAV, LDAP, Odoo, 365): they comply with the whole contract;
- those that **translate** a card (vCard, JSContact): they only convert;
- those that **bring** data (sports engines, the extension): they read from outside and write through the contract.

**The directory already has someone asking for it: a server application** (Python and React). Today it solves users and permissions
on its own, with three modes (no users, own table, LDAP) and a scale of roles. The split:

- **Checking the password** is not Rosetta's: LDAP or whoever runs the login does it. Rosetta neither stores nor sees passwords.
- **Which users exist and in which groups they are** is: a user is a person with an account and a group is a group with its memberships.
- **What each group may do** belongs to each application (its scale of roles); Rosetta says who is in which group.
- **Who may see or change a contacts address book** is Rosetta's: the sharing part of JMAP (section 1, point 7).

The user editor, with its roles and permissions, is a piece of JavaScript that plugs into any application, like the entries
one and the memberships one.

With this, decision 5 changes: the directory is not for later.

## 7. What has been read and what has not

Read in full: RFC 9610, RFC 9670 and RFC 9555. Of RFC 8620, the sections on the methods (`get`, `set`, `changes`, `query`,
`copy`) and the errors; **not** section 7 (live notifications), which is only summarised here. Of RFC 9553, up to section 3.5.2;
not the IANA registries nor the security section.

It has not been checked which servers implement JMAP for Contacts today (the RFCs name none), nor how each real engine (CardDAV,
LDAP, Odoo, Microsoft Graph) behaves against these four verbs: that is the next step, and the documentation of each will have to be
read before writing its adapter.
