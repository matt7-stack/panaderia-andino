'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { patchBackupHistory } = require('./apply-backup-history-compatibility');

const source = fs.readFileSync(path.join(__dirname, '../app.bundle.html'), 'utf8');
const patched = patchBackupHistory(source);
const start = patched.indexOf('  function adminBackupScope(');
const end = patched.indexOf('  function askBackupPhrase()', start);
assert.ok(start >= 0 && end > start);
const ctx = vm.createContext({escapeHTML: value => String(value).replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[char])});
vm.runInContext(patched.slice(start,end) + '\nthis.describe=adminBackupScope; this.render=renderAdminBackupHistory;', ctx);

test('la transformación es idempotente y rechaza código inesperado', () => {
  assert.equal(patchBackupHistory(patched), patched);
  assert.throws(() => patchBackupHistory(patched.replace('function adminBackupScope', 'function renamedBackupScope').replace("item.schema_compatibility === 'compatible'", "false")), /Unexpected backup history anchor/);
});

for (const [scope,version,schema_compatibility,expected] of [
  ['operational',2,'compatible',true],
  ['operational',2,'requires_conversion',false],
  ['operational',2,undefined,false],
  ['operational',2,'unknown',false],
  ['legacy',1,'legacy',true],
  ['legacy',1,undefined,false],
  ['unsupported',3,'compatible',false]
]) {
  test('respaldo '+scope+'/'+version+'/'+String(schema_compatibility), () => {
    const item = {id:'test-id',scope,version,schema_compatibility,label:'<script>test</script>'};
    assert.equal(ctx.describe(item).compatible,expected);
    const markup = ctx.render([item],'synthetic-business','Synthetic <test>');
    const restore = markup.match(/<button[^>]+data-restore-backup="test-id"[^>]*>/)[0];
    assert.equal(restore.includes(' disabled'),!expected);
    assert.match(markup,/data-download-backup="test-id"/);
    assert.match(markup,/&lt;script&gt;test&lt;\/script&gt;/);
    assert.doesNotMatch(markup,/<script>/);
  });
}
