'use strict';
// One local JSON file holds all data. A null path keeps the data in memory only.
// Tables: items, lots, moves, orders, orderLines, picks. nextId holds the id counters.

const fs = require('node:fs');

function emptyData() {
  return {
    nextId: { item: 1, lot: 1, move: 1 },
    items: [],
    lots: [],
    moves: [],
    orders: [],
    orderLines: [],
    picks: [],
  };
}

class Store {
  constructor(path, data) {
    this.path = path;
    this.data = data;
  }

  // Take the next id of a kind: 'item', 'lot' or 'move'.
  newId(kind) {
    const id = this.data.nextId[kind];
    this.data.nextId[kind] = id + 1;
    return id;
  }

  // Write the file in one step. A failed write keeps the old file.
  save() {
    if (this.path === null) return;
    const tmp = `${this.path}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1));
    fs.renameSync(tmp, this.path);
  }
}

// Open the file, or create an empty one. Throw a plain Error with code
// 'BADSTORE' when the file is not a data file.
function openStore(path) {
  if (path === null) return new Store(null, emptyData());
  if (!fs.existsSync(path)) {
    const created = new Store(path, emptyData());
    created.save();
    return created;
  }
  const text = fs.readFileSync(path, 'utf8');
  if (text.trim() === '') return new Store(path, emptyData());
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    const err = new Error('bad data file');
    err.code = 'BADSTORE';
    throw err;
  }
  const keys = Object.keys(emptyData());
  if (!data || typeof data !== 'object' || !keys.every((k) => k in data)) {
    const err = new Error('bad data file');
    err.code = 'BADSTORE';
    throw err;
  }
  return new Store(path, data);
}

module.exports = { Store, openStore };
