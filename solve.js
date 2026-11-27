// solve.js — Muse entry for make.fun "Diff two texts faster"
// ES module. run(input) returns the makefun-diff/1 patch as a plain string.
// input is {old, new} (or a JSON string of it). Output is the patch text itself.
// Rule (from the kit's vendor/makefun-diff/index.js, makefun-diff 1.0.0):
//  lines cut after every '\n' only; last line with no '\n' is a line too.
//  common prefix kept, then common suffix of what is left.
//  between them Myers greedy search, deletion preferred on a tie
//  (deletion candidate x = prevX+1, insertion candidate x = prevX; delete
//  when deletion x >= insertion x), no move past either text's end,
//  no edge-diagonal pruning, snakes follow equal runs to the end.
//  patch: "makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I",
//  hunks "@ os ol ns nl", lines '='/'-'/' +' , deletions before insertions
//  in each change run, up to 3 kept lines before/after a run, runs at most
//  6 kept lines apart share a hunk, a line with no trailing newline is
//  written with one added followed by a '%' line, identical texts = header only.

function tokenize(text) {
  const parts = text.split("\n");
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(parts[i] + "\n");
  if (parts[last] !== "") lines.push(parts[last]);
  return lines;
}

// Myers on integer ids a[0..n), b[0..m). Returns ops: 0 keep, 1 delete, 2 insert.
// V is stored per d as a small Int32Array of length 2d+1 (k = -d..d step 2),
// so total storage is O(D^2) ints, not O(D*(n+m)).
function myers(a, n, b, m) {
  if (n === 0) return new Uint8Array(m).fill(2);
  if (m === 0) return new Uint8Array(n).fill(1);
  const vs = [];
  let foundD = -1;
  outer: for (let d = 0; d <= n + m; d++) {
    const vd = new Int32Array(2 * d + 1);
    vd.fill(-1);
    for (let ki = 0; ki <= 2 * d; ki += 2) {
      const k = ki - d;
      let x;
      if (d === 0) {
        x = 0;
      } else {
        const prev = vs[d - 1];
        // predecessor on k-1 (deletion): index in prev is (k-1)+(d-1)
        const delIdx = k - 1 + (d - 1);
        const insIdx = k + 1 + (d - 1);
        const delX = delIdx >= 0 && delIdx < prev.length ? prev[delIdx] : -1;
        const insX = insIdx >= 0 && insIdx < prev.length ? prev[insIdx] : -1;
        const canDel = delX >= 0 && delX < n;
        // insertion consumes a new line: prevY = insX - (k+1) must be < m
        const canIns = insX >= 0 && insX - k <= m;
        if (!canDel && !canIns) { vd[ki] = -1; continue; }
        if (canDel && (!canIns || delX + 1 >= insX)) x = delX + 1;
        else x = insX;
      }
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      vd[ki] = x;
      if (x >= n && y >= m) { foundD = d; vs.push(vd); break outer; }
    }
    vs.push(vd);
  }
  // Backtrack from (n, m).
  const rev = [];
  let x = n, y = m;
  for (let d = foundD; d > 0; d--) {
    const prev = vs[d - 1];
    const k = x - y;
    const delIdx = k - 1 + (d - 1);
    const insIdx = k + 1 + (d - 1);
    const delX = delIdx >= 0 && delIdx < prev.length ? prev[delIdx] : -1;
    const insX = insIdx >= 0 && insIdx < prev.length ? prev[insIdx] : -1;
    const canDel = delX >= 0 && delX < n;
    const canIns = insX >= 0 && insX - k <= m;
    let isDel;
    if (k === -d) isDel = false;
    else if (k === d) isDel = true;
    else if (canDel && (!canIns || delX + 1 >= insX)) isDel = true;
    else isDel = false;
    const prevX = isDel ? delX : insX;
    const prevY = isDel ? prevX - (k - 1) : prevX - (k + 1);
    // Snake backwards to the point just after the edit step.
    const stopX = isDel ? prevX + 1 : prevX;
    const stopY = isDel ? prevY : prevY + 1;
    while (x > stopX && y > stopY) { rev.push(0); x--; y--; }
    if (isDel) { rev.push(1); x--; }
    else { rev.push(2); y--; }
  }
  while (x > 0 && y > 0) { rev.push(0); x--; y--; }
  rev.reverse();
  return Uint8Array.from(rev);
}

export function run(input) {
  let parsed = input;
  if (typeof input === "string") {
    try { parsed = JSON.parse(input); } catch { parsed = { old: "", new: input }; }
  }
  const oldText = typeof parsed.old === "string" ? parsed.old : "";
  const newText = typeof parsed.new === "string" ? parsed.new : "";
  const a = tokenize(oldText);
  const b = tokenize(newText);
  const n = a.length, m = b.length;

  const idMap = new Map();
  const getId = (s) => {
    let id = idMap.get(s);
    if (id === undefined) { id = idMap.size; idMap.set(s, id); }
    return id;
  };
  const aIds = new Int32Array(n);
  for (let i = 0; i < n; i++) aIds[i] = getId(a[i]);
  const bIds = new Int32Array(m);
  for (let i = 0; i < m; i++) bIds[i] = getId(b[i]);

  let prefix = 0;
  while (prefix < n && prefix < m && aIds[prefix] === bIds[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aIds[n - 1 - suffix] === bIds[m - 1 - suffix]) suffix++;

  const midOps = myers(aIds.subarray(prefix, n - suffix), n - prefix - suffix, bIds.subarray(prefix, m - suffix), m - prefix - suffix);

  // Runs: [{kind, count}] with kind 0 keep, 1 delete, 2 insert, mirroring the reference.
  const runs = [];
  const pushRun = (kind, count) => {
    if (count <= 0) return;
    const last = runs[runs.length - 1];
    if (last && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  };
  pushRun(0, prefix);
  for (const t of midOps) pushRun(t, 1);
  pushRun(0, suffix);

  // Change runs, exactly as the reference builds them.
  const changes = [];
  let o = 0, p = 0, deleted = 0, inserted = 0;
  for (const r of runs) {
    if (r.kind === 0) { o += r.count; p += r.count; continue; }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === 1) { c.dels += r.count; o += r.count; deleted += r.count; }
    else { c.ins += r.count; p += r.count; inserted += r.count; }
  }

  const CONTEXT = 3;
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const written = (op, line) => line.endsWith("\n") ? `${op}${line}` : `${op}${line}\n%\n`;
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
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
      for (; at < c.o; at++) out.push(written("=", a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written("-", a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written("+", b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written("=", a[at]));
  }
  return out.join("");
}

export default run;
