const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

test('first-run store uses dates relative to the current day', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-p0-'));
  const previous = process.env.DIDA_DATA_DIR;
  process.env.DIDA_DATA_DIR = dataDir;
  try {
    const storePath = path.resolve(__dirname, '../../todo_app/lib/store.cjs');
    delete require.cache[storePath];
    const store = require(storePath);
    const state = store.readStore();
    const today = new Date();
    const active = state.tasks.filter(t => t.dueDate && !t.parentId && t.status !== 2);
    const onDay = day => active.filter(t => new Date(t.dueDate).toDateString() === day.toDateString());
    assert.equal(onDay(today).length, 6);
    today.setDate(today.getDate() + 1);
    assert.equal(onDay(today).length, 2);
    assert.deepEqual(store.readStore().tasks.map(t => t.id), state.tasks.map(t => t.id));
    const existing = JSON.stringify({tasks: [{id:'real', title:'existing', dueDate:12345}]});
    fs.writeFileSync(store.STORE_FILE, existing);
    assert.deepEqual(store.readStore().tasks, JSON.parse(existing).tasks);
    assert.equal(fs.readFileSync(store.STORE_FILE, 'utf8'), existing);
    delete require.cache[storePath];
  } finally {
    fs.rmSync(dataDir, {recursive: true, force: true});
    if (previous == null) delete process.env.DIDA_DATA_DIR;
    else process.env.DIDA_DATA_DIR = previous;
  }
});
