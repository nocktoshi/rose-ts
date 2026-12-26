/** Table widths and terminal names for ZK proof versions. */

const pelt = (name: string): string[] => [
  `${name}-a`,
  `${name}-b`,
  `${name}-c`,
];

const COMPUTE_BASIC = [
  'pad',
  'op0',
  'op1',
  'op2',
  'op3',
  'op4',
  'op5',
  'op6',
  'op7',
  'op8',
  'op9',
];

const COMPUTE_EXT = [
  's-size',
  's-leaf',
  's-dyck',
  'f-size',
  'f-leaf',
  'f-dyck',
  'e-size',
  'e-leaf',
  'e-dyck',
  'sf1-s-size',
  'sf1-s-leaf',
  'sf1-s-dyck',
  'sf1-f-size',
  'sf1-f-leaf',
  'sf1-f-dyck',
  'sf1-e-size',
  'sf1-e-leaf',
  'sf1-e-dyck',
  'sf2-s-size',
  'sf2-s-leaf',
  'sf2-s-dyck',
  'sf2-f-size',
  'sf2-f-leaf',
  'sf2-f-dyck',
  'sf2-e-size',
  'sf2-e-leaf',
  'sf2-e-dyck',
  'sf3-s-size',
  'sf3-s-leaf',
  'sf3-s-dyck',
  'sf3-f-size',
  'sf3-f-leaf',
  'sf3-f-dyck',
  'sf3-e-size',
  'sf3-e-leaf',
  'sf3-e-dyck',
  'f-h-size',
  'f-h-leaf',
  'f-h-dyck',
  'f-t-size',
  'f-t-leaf',
  'f-t-dyck',
  'f-th-size',
  'f-th-leaf',
  'f-th-dyck',
  'f-tt-size',
  'f-tt-leaf',
  'f-tt-dyck',
  'f-tth-size',
  'f-tth-leaf',
  'f-tth-dyck',
  'f-ttt-size',
  'f-ttt-leaf',
  'f-ttt-dyck',
  'fcons-inv',
].flatMap(pelt);

const COMPUTE_MEGA = [
  'ln',
  'sfcons-inv',
  'opc',
  'stack-kv',
  'decode-mset',
  'op0-mset',
].flatMap(pelt);

const MEMORY_BASIC = [
  'pad',
  'axis',
  'axis-ioz',
  'axis-flag',
  'leaf-l',
  'leaf-r',
  'op-l',
  'op-r',
  'count',
  'count-inv',
  'dmult',
  'mult',
  'mult-lc',
  'mult-rc',
];

const MEMORY_EXT_V2 = [
  'parent-size',
  'parent-dyck',
  'parent-leaf',
  'lc-size',
  'lc-dyck',
  'lc-leaf',
  'rc-size',
  'rc-dyck',
  'rc-leaf',
  'inv',
].flatMap(pelt);

const MEMORY_EXT_V01 = [
  'input',
  ...[
    'parent-size',
    'parent-dyck',
    'parent-leaf',
    'lc-size',
    'lc-dyck',
    'lc-leaf',
    'rc-size',
    'rc-dyck',
    'rc-leaf',
    'inv',
  ],
].flatMap(pelt);

const MEMORY_MEGA = [
  'ln',
  'nc',
  'kvs',
  'kvs-ioz',
  'kvsf',
  'decode-mset',
  'op0-mset',
  'data-k',
].flatMap(pelt);

export interface TableSpec {
  readonly name: string;
  readonly base: number;
  readonly ext: number;
  readonly mega: number;
  readonly full: number;
  readonly terminals: readonly string[];
}

const computeTerminals = [
  'compute-s-size',
  'compute-s-leaf',
  'compute-s-dyck',
  'compute-f-size',
  'compute-f-leaf',
  'compute-f-dyck',
  'compute-e-size',
  'compute-e-leaf',
  'compute-e-dyck',
  'compute-decode-mset',
  'compute-op0-mset',
].flatMap(pelt);

const memoryTerminals = [
  'memory-nc',
  'memory-kvs',
  'memory-decode-mset',
  'memory-op0-mset',
].flatMap(pelt);

const spec = (
  name: string,
  basic: readonly string[],
  ext: readonly string[],
  mega: readonly string[],
  terminals: readonly string[],
): TableSpec => ({
  name,
  base: basic.length,
  ext: ext.length,
  mega: mega.length,
  full: basic.length + ext.length + mega.length,
  terminals,
});

/** Tables in `t-order`: `%memory` then `%compute` (LSB-first cord order). */
export const tablesForVersion = (version: number): TableSpec[] => {
  const memoryExt = version <= 1 ? MEMORY_EXT_V01 : MEMORY_EXT_V2;
  return [
    spec('memory', MEMORY_BASIC, memoryExt, MEMORY_MEGA, memoryTerminals),
    spec('compute', COMPUTE_BASIC, COMPUTE_EXT, COMPUTE_MEGA, computeTerminals),
  ];
};

export const allTerminalNames = (version: number): string[][] =>
  tablesForVersion(version).map(table => [...table.terminals]);
