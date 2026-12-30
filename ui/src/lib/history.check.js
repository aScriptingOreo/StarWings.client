// node ui/src/lib/history.check.js
import assert from 'node:assert';
import { history } from './history.js';

const h = history(3);
h.seed('tab', 'me');
assert(!h.back && !h.forward);
h.change('tab', 'map');
h.seed('map', 'all'); // the page comes up: no step of its own
h.commit();
h.change('map', 'lorville');
h.commit();
assert.equal(h.go(-1).map, 'all'); // only the last thing goes back
assert.equal(h.value('tab'), 'map');
assert.equal(h.go(-1).tab, 'me');
assert.equal(h.go(-1), null);
assert.equal(h.go(1).tab, 'map');
h.change('map', 'orison'); // a new pick drops what was ahead
h.commit();
assert(!h.forward);
h.change('map', 'area18');
h.commit();
assert.equal(h.go(-1).map, 'orison');
assert.equal(h.go(-1).map, 'all');
assert.equal(h.go(-1), null); // capped at 3
console.log('history ok');
