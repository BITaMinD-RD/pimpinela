import test from 'node:test';
import assert from 'node:assert/strict';
import { OrganizationsEntry } from '../OrganizationsEntry.js';

test('la libreria no trae clases que junten roles; quien la use las declara con addGroup', () => {
  assert.deepEqual(OrganizationsEntry.GROUPS, {});
  assert.equal(OrganizationsEntry.rolesOf('invitees'), undefined);

  OrganizationsEntry.addGroup('invitees', ['person', 'organization']);
  try {
    assert.deepEqual(OrganizationsEntry.rolesOf('invitees'), ['person', 'organization']);
    assert.deepEqual(OrganizationsEntry.filterOf('invitees'), { operator: 'OR', conditions: [{ role: 'person' }, { role: 'organization' }] });
    const entries = [{ id: 'a', roles: ['person'] }, { id: 'b', roles: ['organization'] }, { id: 'c', roles: ['site'] }];
    assert.deepEqual(OrganizationsEntry.ofKind(entries, 'invitees').map(e => e.id), ['a', 'b']);
    // Una nueva sin roles se queda con el primero
    assert.deepEqual(OrganizationsEntry.withKind([], 'invitees', [{ id: 'n' }]).map(e => e.roles), [['person']]);
  } finally {
    delete OrganizationsEntry.GROUPS.invitees;
  }
});
