'use strict';

const { Readable } = require('node:stream');
const glob = require('glob-upstream');

// Keep glob's traversal and options; HTMLHint consumes only data, error and end.
function globStream(pattern, options) {
    return Readable.from(glob.globIterate(pattern, options), { objectMode: true });
}

module.exports = { ...glob, globStream };
