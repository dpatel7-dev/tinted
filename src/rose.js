'use strict';
// Rosé, tinted's chameleon: rose at the front, turning violet and teal towards the
// tail, the way a chameleon changes colour. The same picture is in pca and on the website.

const Sprite = require('./sprite');

const BIG = [
  '............................',
  '...................RR.......',
  '..........rrrrr...RRRR......',
  '........vvVVmmRrrRRRRRR.....',
  '.......VVVVmVmRRRRRRRRRR....',
  '......VVvVVmmRmrRRRRRRWWWR..',
  '.....TVVVVmVmRRRRRRRRWWKKWR.',
  '....TTVVvVmmRmRrRRRRRWKKKWRR',
  'TTTTTTVVVmVmRRRRRRRRRRWWWRRR',
  'T...TTVVVVmmRmRrRRRRRRRMMMR.',
  'T.TT..LLLLLLLLLLLLLLRRRRRR..',
  'T..T...VV....mm...RR........',
  '.TT....VV....mm...RR........',
  'BBBBBBBVVBBBBmmBBBBRRBBBBBBB',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbb',
];
const SMALL = [
  '.......RR...',
  '.....RRRRR..',
  '..vVVmRRWWR.',
  '.VVVmRRRWKKR',
  'TTVmRRRRRWRM',
  'T.LLLLLLLL..',
  '.T..V..m.R..',
  'BBBBBBBBBBBB',
];
// eyes shut, for a blink
const BLINK = Sprite.edit(BIG, { 6: BIG[6].slice(0, 21) + 'RRRRR' + BIG[6].slice(26), 7: BIG[7].slice(0, 21) + 'rrrrr' + BIG[7].slice(26), 5: BIG[5].slice(0, 22) + 'RRR' + BIG[5].slice(25), 8: BIG[8].slice(0, 22) + 'RRR' + BIG[8].slice(25) });

const INK = {
  R: '#ee7f9c', r: '#c8557a', m: '#c587cf', V: '#9d86f0', v: '#7a62d0', T: '#4fc3b4',
  L: '#ffd0db', W: '#fff4ee', K: '#2b1d2e', M: '#a8395e', B: '#9a6a44', b: '#6e4a30',
};
// now and then Rosé tints itself: the same picture in other colours
const TINTS = [
  INK,
  { ...INK, R: '#f2a65a', r: '#cf7d34', m: '#e39a7a', L: '#ffe2bf', M: '#a8552a' },
  { ...INK, R: '#5cc8b8', r: '#2f9a8e', m: '#7fb3d8', V: '#7fa0f0', T: '#ee7f9c', L: '#d4f4ee', M: '#1f6f66' },
];

module.exports = { BIG, SMALL, BLINK, INK, TINTS };
