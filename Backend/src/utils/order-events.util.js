const { EventEmitter } = require('node:events');

const updates = new EventEmitter();
const notify = (code) => updates.emit(String(code));

module.exports = { updates, notify };
