import type { Group, Rule } from './types';

export function isGroup(n: Group | Rule): n is Group {
  return Array.isArray((n as Group).rules);
}

export function withIds(node: Group): Group {
  let counter = 0;
  const next = () => `n${++counter}`;
  const walk = (n: Group | Rule): Group | Rule => {
    const id = n.id || next();
    if (isGroup(n)) return { ...n, id, rules: n.rules.map(walk) };
    return { ...n, id };
  };
  // root id first to keep numbering stable (n1 = root)
  const rootId = node.id || next();
  return { ...node, id: rootId, rules: node.rules.map(walk) };
}

export function mapTree(node: Group | Rule, fn: (n: Group | Rule) => Group | Rule): Group | Rule {
  const m = fn(node);
  if (isGroup(m)) return { ...m, rules: m.rules.map((c) => mapTree(c, fn)) };
  return m;
}

export function patchNode(tree: Group, id: string, patch: Partial<Group> & Partial<Rule>): Group {
  return mapTree(tree, (n) => (n.id === id ? { ...n, ...patch } : n)) as Group;
}

export function dropNode(node: Group, id: string): Group {
  return {
    ...node,
    rules: node.rules.filter((c) => c.id !== id).map((c) => (isGroup(c) ? dropNode(c, id) : c)),
  };
}

export function addToGroup(tree: Group, gid: string, child: Group | Rule): Group {
  // Walk explicitly and append WITHOUT re-walking the new child — re-walking it
  // would let a duplicate id append the child to itself and recurse forever.
  const walk = (n: Group | Rule): Group | Rule => {
    if (!isGroup(n)) return n;
    const rules = n.rules.map(walk);
    return n.id === gid ? { ...n, rules: [...rules, child] } : { ...n, rules };
  };
  return walk(tree) as Group;
}

let _idSeq = 0;
/** A process-unique node id (never collides with persisted `n1`/`g` ids). */
export function freshId(): string {
  const g = globalThis as { crypto?: { randomUUID?: () => string } };
  return g.crypto?.randomUUID ? g.crypto.randomUUID() : `nid-${++_idSeq}-${Math.round(performance.now())}`;
}

export function countRules(node: Group | Rule): number {
  if (!isGroup(node)) return 1;
  return node.rules.reduce((a, n) => a + countRules(n), 0);
}
