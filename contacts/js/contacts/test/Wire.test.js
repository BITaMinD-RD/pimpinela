// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCases } from './cases.js';
import { ListStore } from 'pimpinela-core/ListStore.js';
import { Wire } from 'pimpinela-core/Wire.js';
import { WireStore } from 'pimpinela-core/WireStore.js';
import { Membership } from '../Membership.js';
import { ENTRY_CONDITIONS, MEMBERSHIP_CONDITIONS, ENTRY_SORTS, MEMBERSHIP_SORTS } from '../Conditions.js';
import { Compliance } from 'pimpinela-core/compliance/Compliance.js';

/** @type {Compliance.Cases} */
const DATA = loadCases();
for (const role of DATA.looseRoles) Membership.addLooseRole(role);
const CAPABILITY = 'urn:pimpinela:contacts';
const CONDITIONS = { entries: ENTRY_CONDITIONS, memberships: MEMBERSHIP_CONDITIONS };
const SORTS = { entries: ENTRY_SORTS, memberships: MEMBERSHIP_SORTS };

const listStore = (items, conditions) => new ListStore({ list: ListStore.memory(items), conditions: CONDITIONS[conditions], sorts: SORTS[conditions] });

// the same cases as the stores that are here, through the wire: the request and the answer go through json
for (const testCase of DATA.cases) {
  test(`WireStore: ${testCase.name}`, () => Compliance.runCase(testCase, ({ items, conditions }) => {
    const store = listStore(items, conditions);
    return new WireStore({ send: Wire.local({ [conditions]: store }, [CAPABILITY]), kind: conditions, capability: CAPABILITY });
  }, DATA.datasets));
}
