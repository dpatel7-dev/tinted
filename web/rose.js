// Made by tools/make-web-rose.js from src/rose.js (the same Rosé as in the terminal). Don't edit by hand.
(function () {
  'use strict';
  const ROSE = {"BIG":["............................","...................RR.......","..........rrrrr...RRRR......","........vvVVmmRrrRRRRRR.....",".......VVVVmVmRRRRRRRRRR....","......VVvVVmmRmrRRRRRRWWWR..",".....TVVVVmVmRRRRRRRRWWKKWR.","....TTVVvVmmRmRrRRRRRWKKKWRR","TTTTTTVVVmVmRRRRRRRRRRWWWRRR","T...TTVVVVmmRmRrRRRRRRRMMMR.","T.TT..LLLLLLLLLLLLLLRRRRRR..","T..T...VV....mm...RR........",".TT....VV....mm...RR........","BBBBBBBVVBBBBmmBBBBRRBBBBBBB","bbbbbbbbbbbbbbbbbbbbbbbbbbbb"],"BLINK":["............................","...................RR.......","..........rrrrr...RRRR......","........vvVVmmRrrRRRRRR.....",".......VVVVmVmRRRRRRRRRR....","......VVvVVmmRmrRRRRRRRRRR..",".....TVVVVmVmRRRRRRRRRRRRRR.","....TTVVvVmmRmRrRRRRRrrrrrRR","TTTTTTVVVmVmRRRRRRRRRRRRRRRR","T...TTVVVVmmRmRrRRRRRRRMMMR.","T.TT..LLLLLLLLLLLLLLRRRRRR..","T..T...VV....mm...RR........",".TT....VV....mm...RR........","BBBBBBBVVBBBBmmBBBBRRBBBBBBB","bbbbbbbbbbbbbbbbbbbbbbbbbbbb"],"INK":{"R":"#ee7f9c","r":"#c8557a","m":"#c587cf","V":"#9d86f0","v":"#7a62d0","T":"#4fc3b4","L":"#ffd0db","W":"#fff4ee","K":"#2b1d2e","M":"#a8395e","B":"#9a6a44","b":"#6e4a30"},"TINTS":[{"R":"#ee7f9c","r":"#c8557a","m":"#c587cf","V":"#9d86f0","v":"#7a62d0","T":"#4fc3b4","L":"#ffd0db","W":"#fff4ee","K":"#2b1d2e","M":"#a8395e","B":"#9a6a44","b":"#6e4a30"},{"R":"#f2a65a","r":"#cf7d34","m":"#e39a7a","V":"#9d86f0","v":"#7a62d0","T":"#4fc3b4","L":"#ffe2bf","W":"#fff4ee","K":"#2b1d2e","M":"#a8552a","B":"#9a6a44","b":"#6e4a30"},{"R":"#5cc8b8","r":"#2f9a8e","m":"#7fb3d8","V":"#7fa0f0","v":"#7a62d0","T":"#ee7f9c","L":"#d4f4ee","W":"#fff4ee","K":"#2b1d2e","M":"#1f6f66","B":"#9a6a44","b":"#6e4a30"}]};
  /** Draw a picture onto a canvas (one canvas pixel per picture pixel). */
  ROSE.draw = function (canvas, grid, ink) {
    const g = canvas.getContext('2d');
    g.clearRect(0, 0, canvas.width, canvas.height);
    grid.forEach((row, y) => { for (let x = 0; x < row.length; x++) { const c = ink[row[x]]; if (c) { g.fillStyle = c; g.fillRect(x, y, 1, 1); } } });
  };
  window.ROSE = ROSE;
})();
