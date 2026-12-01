'use strict';
// Writes web/rose.js from src/rose.js, so the window draws the same Rosé as the terminal.
//   node tools/make-web-rose.js
const fs = require('fs');
const path = require('path');
const R = require('../src/rose');
const out = `// Made by tools/make-web-rose.js from src/rose.js (the same Rosé as in the terminal). Don't edit by hand.
(function () {
  'use strict';
  const ROSE = ${JSON.stringify({ BIG: R.BIG, BLINK: R.BLINK, INK: R.INK, TINTS: R.TINTS })};
  /** Draw a picture onto a canvas (one canvas pixel per picture pixel). */
  ROSE.draw = function (canvas, grid, ink) {
    const g = canvas.getContext('2d');
    g.clearRect(0, 0, canvas.width, canvas.height);
    grid.forEach((row, y) => { for (let x = 0; x < row.length; x++) { const c = ink[row[x]]; if (c) { g.fillStyle = c; g.fillRect(x, y, 1, 1); } } });
  };
  window.ROSE = ROSE;
})();
`;
fs.writeFileSync(path.join(__dirname, '..', 'web', 'rose.js'), out);
console.log('wrote web/rose.js');
