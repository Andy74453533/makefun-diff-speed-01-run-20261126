// Fast drop-in for makefun-diff 1.0.0: returns, for every input { old, new }, exactly the patch
// makefun-diff 1.0.0 returns, but faster. The rule, as the house baseline's header states it:
// lines are cut after every "\n" (the only separator; a "\r" is part of its line) and a last line
// with no "\n" is a line too; two lines are equal only when they are the same code units, newline
// or its absence included. The common prefix of lines is kept, then the common suffix of the lines
// left; between them Myers's greedy search from the first lines, keeping on each diagonal the path
// reaching furthest into the old text and, when a deletion and an insertion reach the same point,
// the deletion's, never moving past either text's end, pruning no edge diagonal, and following every
// run of lines equal in both as far as it goes; the first path to reach both ends is the script.
// The patch is a header line, then hunks with "@ os ol ns nl" lines and "=" / "-" / "+" lines,
// deletions before insertions in each run, up to 3 kept lines before and after, runs at most 6 kept
// lines apart sharing a hunk, a line ending its text with no newline written with one and followed
// by a "%" line; identical texts give the first line alone.
//
// Speed comes from three things: lines are hashed to small integers once (so every later comparison
// is an integer comparison on typed arrays, never a string comparison), the search keeps its furthest
// points in one Int32Array per edit depth (no object per diagonal, no linked path components), and
// the patch is built from the line arrays with a single join. The search itself is the same greedy
// Myers walk, diagonal by diagonal, with the same tie-break, so the script it finds is the same one.

/** The patch's first word. */
export const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
export const CONTEXT = 3;

/** The op kinds, as small integers so runs stay cheap. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** A furthest point no path reached: no old position is ever below -1. */
const UNDEF = -2;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function splitLines(text) {
  const lines = [];
  let start = 0;
  const len = text.length;
  while (start < len) {
    const nl = text.indexOf('\n', start);
    if (nl === -1) {
      lines.push(text.slice(start));
      break;
    }
    lines.push(text.slice(start, nl + 1));
    start = nl + 1;
  }
  return lines;
}

/** Each line's id in a table shared by both texts, so equal lines share an id. */
function lineIds(lines, table) {
  const ids = new Int32Array(lines.length);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let id = table.get(line);
    if (id === undefined) {
      id = table.size;
      table.set(line, id);
    }
    ids[i] = id;
  }
  return ids;
}

/**
 * The edit script of a into b as runs [kind, count] in order, by the header's rule: for
 * d = 0, 1, 2, ... edits and each diagonal k = x - y from -d to d in steps of 2, the furthest
 * point a path of d edits reaches on k is one old line past the furthest (d-1)-point on k - 1
 * (a deletion) or one new line past the furthest (d-1)-point on k + 1 (an insertion), whichever
 * lies further into the old text, the deletion when both reach the same point; a move past the
 * end of either text is no candidate; from that point the path keeps every line equal in both
 * as far as it can; the first path to reach the ends of both texts is the script.
 */
function editRuns(a, b) {
  const n = a.length;
  const m = b.length;
  // trace[d] holds, for each diagonal k of depth d, the old position its furthest path reached
  // (after its run of equal lines), at index k + d; UNDEF where no path reached the diagonal.
  const trace = [];
  let x = -1;
  let y = -1;
  while (x + 1 < n && y + 1 < m && a[x + 1] === b[y + 1]) {
    x++;
    y++;
  }
  const v0 = new Int32Array(1);
  v0[0] = x;
  trace.push(v0);
  if (x + 1 >= n && y + 1 >= m) return x >= 0 ? [[KEEP, x + 1]] : [];

  let foundD = -1;
  let foundK = 0;
  for (let d = 1; d <= n + m; d++) {
    const prev = trace[d - 1];
    const cur = new Int32Array(2 * d + 1);
    let done = false;
    // Indices into the previous depth for the deletion neighbour (k - 1) and the insertion
    // neighbour (k + 1); each rises by 2 as k rises by 2. The deletion neighbour of k = -d
    // and the insertion neighbour of k = d do not exist.
    let delIdx = -2;
    let insIdx = 0;
    let curIdx = 0;
    for (let k = -d; k <= d; k += 2) {
      const delX = k > -d ? prev[delIdx] : UNDEF;
      const insX = k < d ? prev[insIdx] : UNDEF;
      const canDel = delX !== UNDEF && delX + 1 < n;
      const canIns = insX !== UNDEF && insX - k < m;
      delIdx += 2;
      insIdx += 2;
      if (!canDel && !canIns) {
        cur[curIdx] = UNDEF;
        curIdx += 2;
        continue;
      }
      // Further into the old text wins; on a tie the deletion does.
      let xx = canDel && (!canIns || delX + 1 >= insX) ? delX + 1 : insX;
      let yy = xx - k;
      while (xx + 1 < n && yy + 1 < m && a[xx + 1] === b[yy + 1]) {
        xx++;
        yy++;
      }
      cur[curIdx] = xx;
      curIdx += 2;
      if (xx + 1 >= n && yy + 1 >= m) {
        foundD = d;
        foundK = k;
        done = true;
        break;
      }
    }
    trace.push(cur);
    if (done) break;
  }
  if (foundD < 0) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Walk the trace back from the reaching point, re-choosing each step the way the search did,
  // and collect the runs in reverse: each step's run of equal lines, then its one edit.
  const rev = [];
  let d = foundD;
  let k = foundK;
  x = trace[d][k + d];
  while (d > 0) {
    const prev = trace[d - 1];
    let delX = UNDEF;
    let insX = UNDEF;
    if (k > -d) delX = prev[k - 1 + d - 1];
    if (k < d) insX = prev[k + 1 + d - 1];
    const canDel = delX !== UNDEF && delX + 1 < n;
    const canIns = insX !== UNDEF && insX - k < m;
    let preX;
    let kind;
    if (canDel && (!canIns || delX + 1 >= insX)) {
      preX = delX + 1;
      kind = DELETE;
    } else {
      preX = insX;
      kind = INSERT;
    }
    const kept = x - preX;
    if (kept > 0) rev.push([KEEP, kept]);
    rev.push([kind, 1]);
    x = kind === DELETE ? delX : insX;
    k += kind === DELETE ? -1 : 1;
    d--;
  }
  if (x + 1 > 0) rev.push([KEEP, x + 1]);
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const step = rev[i];
    const last = runs.length > 0 ? runs[runs.length - 1] : undefined;
    if (last !== undefined && last[0] === step[0]) last[1] += step[1];
    else runs.push([step[0], step[1]]);
  }
  return runs;
}

/** A line as the patch writes it, pushed as pieces so the common case builds no intermediate string: its op, the line, a newline, and "%" on a line of its own when it had none. */
function writeLine(out, op, line) {
  if (line.endsWith('\n')) {
    out.push(op, line);
  } else {
    out.push(`${op}${line}\n%\n`);
  }
}

/** make.fun's own patch of input.old into input.new (the header). */
export function diffPatch(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const table = new Map();
  const aLines = splitLines(input.old);
  const bLines = splitLines(input.new);
  const a = lineIds(aLines, table);
  const b = lineIds(bLines, table);
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  const middle = editRuns(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix));
  for (const step of middle) {
    const last = runs.length > 0 ? runs[runs.length - 1] : undefined;
    if (last !== undefined && last[0] === step[0]) last[1] += step[1];
    else runs.push([step[0], step[1]]);
  }
  if (suffix > 0) runs.push([KEEP, suffix]);

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const [kind, count] of runs) {
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes.length > 0 ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.length > 0 ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) writeLine(out, '=', aLines[at]);
      for (let i = 0; i < c.dels; i++) writeLine(out, '-', aLines[c.o + i]);
      for (let i = 0; i < c.ins; i++) writeLine(out, '+', bLines[c.p + i]);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) writeLine(out, '=', aLines[at]);
  }
  return out.join('');
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  return diffPatch(input);
}
