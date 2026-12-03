# contacts-ui

The screens of `contacts` (the core in `../contacts/`). `MasterEditorView` is the screen of any editor (each brings its fields; it uses `<wax-list-manager>` (with a `<wax-item-list>` inside), `<wax-combobox>`, `<wax-ask-each>` and `TextSearch`; the page loads the elements). `DetailsBlock` shows the details of an entry (contact, address, color) as a line with an Edit button, the same for everything: a field only has to say `details`. A field with `inherits` shows, greyed and saying whose it is, what comes from above when the entry has none (`MasterEditorView.underOf`): the view reads entries and memberships from its editor's repository, so the application gives nothing; `fallback` is what its kind says when nobody does. In the edit form a ↺ button goes back to the inherited value, and saving leaves the field empty. `Floating.pickOrCreate` is the Nuevo of a relation: choose one that exists or create it. `MembersView` goes inside its card through `panel`: the people of a team or organization, or where a person is, with their role, to add, change, remove and move up (↑: the first is the main one). The other one: the editor of grounds (sites), `SiteEditorView`. It draws and collects clicks; who validates
and writes is the `SiteEditor` that the application gives it (`editor`), so it knows nothing of where the data lives.

```html
<link rel="stylesheet" href="lib/contacts-ui/contacts-ui.css">  <!-- in an application, where the folders sit under lib/ -->
```

It imports the sibling folder `../contacts/` (`Sources`, `OrganizationsEntry`, `Membership`, ...) by its path, and `forms`, `history` and `text` by the name
they have in the package: `pimpinela-contacts/forms/Dirty.js`, `pimpinela-contacts/history/BackClose.js`, `pimpinela-contacts/text/TextSearch.js`. Those three are
**generated copies** of modules of `webutils` (see the README of the repository), and an application says where it has them in its import map (or Node
resolves them in the package), so they need not sit next to this folder. It needs Web Awesome loaded by the page (the `wa-dialog` and `wa-color-picker`). The lists, the comboboxes and the question when removing are the `wax-*` elements of [webawesome-extras](../../../../webawesome-extras) (`wax-item-list`, `wax-combobox`, `wax-list-manager`, `wax-ask-each`), which the screens create by their tag: the page loads them (its autoloader, `webawesome-extras.loader.js`) and has Lit in its import map. The copy that applications carry of this
folder is generated too: it is changed here.

## Tests

    cd js/contacts-ui && node --test test/*.test.js     # or: npm test

No network and no browser: the views run on a fake DOM. They need the generated copies in `js/` to be there (they are committed).

## Users

`UsersView` is the screen of the users (accounts of `lib/contacts`: a person with the role `user`, its `userName` and `active`). It is a composition, not a new editor stack:
`MasterEditorView` draws the list and the form (the fields are data, `UsersView.FIELDS`), `UsersEditor` (an `EntryEditor` of the class `users`) validates and writes, and the groups
of a user are the `MembersView` that a person already has. What is new is small: `UsersEditor` (create a person with an account, or give an account to one that is already there with
`person`; remove the account, which only takes the role `user` away: the person and their groups stay; the list sorted by `userName` by the store), `UsersDirectory` (what each row says,
and the groups a user ends up in going up the hierarchy, one `memberDeep` query) and `PasswordChange` (the port call).

```js
const users = new UsersView({ repo, element, passwords: { set: async (userId, password) => {} }, groups: ['organizations', 'teams'] });
await users.start();
```

- `repo`: the usual one of the editors (`getMaster`, `storeOf`...).
- `passwords` (optional port): `set(userId, password)`, which rejects with an error whose message is shown. Only if given the screen offers *Cambiar contraseña*: a dialog asks for it twice,
  calls the port and clears both boxes as soon as the call returns. The password is only an argument of that call (`PasswordChange.apply`): it never reaches the repository, the entry, the editors or any state of the view.
  Without the port there is no password control at all.
- `groups` (optional): the classes that can be chosen as groups; by default `MembershipEditor.DEFAULTS.groups`.
- Each row: user name, the shown name of the person, the direct groups; an inactive user is struck through and says `inactivo`. In the detail, *En total* lists every group reached going up.
- `MasterEditorView` gained three options for this: `pin: false` (no pin), `fadedOf` (faded rows) and `removeQuestion` (with `labels.remove`: quitar, not borrar).

