import test from 'node:test';
import assert from 'node:assert/strict';
import { OrganizationsEntry } from '../OrganizationsEntry.js';

test('the library brings no kinds that join roles; whoever uses it declares them with addGroup', () => {
  assert.deepEqual(OrganizationsEntry.GROUPS, {});
  assert.equal(OrganizationsEntry.rolesOf('invitees'), undefined);

  OrganizationsEntry.addGroup('invitees', ['person', 'organization']);
  try {
    assert.deepEqual(OrganizationsEntry.rolesOf('invitees'), ['person', 'organization']);
    assert.deepEqual(OrganizationsEntry.filterOf('invitees'), { operator: 'OR', conditions: [{ role: 'person' }, { role: 'organization' }] });
    const entries = [{ id: 'a', roles: ['person'] }, { id: 'b', roles: ['organization'] }, { id: 'c', roles: ['site'] }];
    assert.deepEqual(OrganizationsEntry.ofKind(entries, 'invitees').map(e => e.id), ['a', 'b']);
    // A new one without roles gets the first one
    assert.deepEqual(OrganizationsEntry.withKind([], 'invitees', [{ id: 'n' }]).map(e => e.roles), [['person']]);
  } finally {
    delete OrganizationsEntry.GROUPS.invitees;
  }
});
