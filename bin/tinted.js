#!/usr/bin/env node
'use strict';
require('../src/cli').main(process.argv.slice(2)).catch((e) => {
  process.stderr.write('\n  tinted: ' + (e && e.message ? e.message : e).split('\n').join('\n  ') + '\n\n');
  process.exit(1);
});
