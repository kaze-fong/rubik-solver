import Cube from 'cubejs';
import {
    NxNCube,
    FACES,
    simplifyMoves,
    type FaceId,
} from './cubeModel.ts';

let cubejsInitialized = false;
function ensureCubejsInit(): void {
    if (!cubejsInitialized) {
        Cube.initSolver();
        cubejsInitialized = true;
    }
}

function invertMove(m: string): string {
    if (m.endsWith("'")) return m.slice(0, -1);
    if (m.endsWith('2')) return m;
    return `${m}'`;
}

function invertSeq(moves: string[]): string[] {
    return moves.slice().reverse().map(invertMove);
}

interface CenterCommutator {
    srcFace: FaceId;
    srcR: number;
    srcC: number;
    moves: string[];
}

const centerCommCache = new Map<number, Map<string, CenterCommutator[]>>();

const INNER_SLICES_4: readonly string[] = ['2U', '2D', '2F', '2B', '2L', '2R'];
const INNER_SLICES_5: readonly string[] = ['2U', '2D', 'E', '2F', '2B', 'S', '2L', '2R', 'M'];

function sliceAxis(s: string): number {
    if (s === 'E') return 0;
    if (s === 'S') return 1;
    if (s === 'M') return 2;
    const ch = s[1];
    if (ch === 'U' || ch === 'D') return 0;
    if (ch === 'F' || ch === 'B') return 1;
    return 2;
}

function faceAxis(f: FaceId): number {
    if (f === 'U' || f === 'D') return 0;
    if (f === 'F' || f === 'B') return 1;
    return 2;
}

function getCenterCommutators(n: number): Map<string, CenterCommutator[]> {
    const cached = centerCommCache.get(n);
    if (cached) return cached;

    const table = new Map<string, CenterCommutator[]>();
    const solved = new NxNCube(n);
    const total = 6 * n * n;

    const addEntry = (dst: FaceId, dstR: number, dstC: number, entry: CenterCommutator) => {
        const key = `${dst}:${dstR}:${dstC}`;
        let list = table.get(key);
        if (!list) {
            list = [];
            table.set(key, list);
        }
        const existing = list.find(
            e => e.srcFace === entry.srcFace && e.srcR === entry.srcR && e.srcC === entry.srcC
        );
        if (!existing) {
            list.push(entry);
        }
    };

    const idxToCoords = (idx: number): { face: FaceId; r: number; c: number } => {
        const perFace = n * n;
        const fi = Math.floor(idx / perFace);
        const rem = idx % perFace;
        return { face: FACES[fi], r: Math.floor(rem / n), c: rem % n };
    };

    for (const dst of FACES) {
        const dAxis = faceAxis(dst);
        const dstTurns = [dst, `${dst}'`, `${dst}2`];

        const slicesForN = n === 5 ? INNER_SLICES_5 : INNER_SLICES_4;
        for (let axis = 0; axis < 3; axis++) {
            if (axis === dAxis) continue;
            const axisSlices = slicesForN.filter(s => sliceAxis(s) === axis);
            const slicePairs: Array<[string, string]> = [];
            for (let a = 0; a < axisSlices.length; a++) {
                for (let b = 0; b < axisSlices.length; b++) {
                    if (a !== b) slicePairs.push([axisSlices[a], axisSlices[b]]);
                }
            }

            for (const [firstSlice, secondSlice] of slicePairs) {
                const sliceTurnsA = [firstSlice, `${firstSlice}'`, `${firstSlice}2`];
                const sliceTurnsB = [secondSlice, `${secondSlice}'`, `${secondSlice}2`];

                for (const s1 of sliceTurnsA) {
                    for (const s2 of sliceTurnsB) {
                    const isHalf1 = s1.endsWith('2');
                    const isHalf2 = s2.endsWith('2');
                    if (isHalf1 !== isHalf2) continue;

                    for (const dt of dstTurns) {
                        const dtInv = invertMove(dt);
                        const seq = [s1, dt, s2, dtInv, invertMove(s1), dt, invertMove(s2), dtInv];

                        const test = solved.clone();
                        test.apply(seq);

                        const changed: number[] = [];
                        for (let i = 0; i < total; i++) {
                            if (test.state[i] !== solved.state[i]) changed.push(i);
                        }

                        if (changed.length !== 2) continue;

                        const c0 = idxToCoords(changed[0]);
                        const c1 = idxToCoords(changed[1]);
                        if (c0.face === c1.face) continue;

                        const isCenter = (p: { r: number; c: number }) =>
                            p.r >= 1 && p.r <= n - 2 && p.c >= 1 && p.c <= n - 2;
                        if (!isCenter(c0) || !isCenter(c1)) continue;

                        const dstPos = c0.face === dst ? c0 : c1.face === dst ? c1 : null;
                        const srcPos = c0.face === dst ? c1 : c1.face === dst ? c0 : null;
                        if (!dstPos || !srcPos) continue;

                        const markerIdx = solved.idx(dstPos.face, dstPos.r, dstPos.c);
                        const invTest = new NxNCube(n);
                        invTest.state.fill('U');
                        invTest.state[markerIdx] = 'D';
                        invTest.apply(invertSeq(seq));
                        const originIdx = invTest.state.indexOf('D');
                        const origin = idxToCoords(originIdx);

                        if (origin.face !== srcPos.face) continue;

                        // Register direct commutator and its dst-conjugates so 5x5 t-centers reach all 5 other faces
                        const dstPreTurns = ['', dst, `${dst}'`, `${dst}2`];
                        for (const pre of dstPreTurns) {
                            const fullSeq = pre ? [pre, ...seq, invertMove(pre)] : seq;
                            const rotCount = pre === '' ? 0 : pre === dst ? 1 : pre === `${dst}2` ? 2 : 3;
                            const [targetR, targetC] = rotateCoordsCW(dstPos.r, dstPos.c, n, 4 - rotCount);
                            addEntry(dstPos.face, targetR, targetC, {
                                srcFace: origin.face,
                                srcR: origin.r,
                                srcC: origin.c,
                                moves: fullSeq,
                            });
                        }
                    }
                }
            }
            }
        }
    }

    centerCommCache.set(n, table);
    return table;
}

function rotateCoordsCW(r: number, c: number, n: number, times: number): [number, number] {
    let rr = r;
    let cc = c;
    const t = ((times % 4) + 4) % 4;
    for (let i = 0; i < t; i++) {
        const nr = cc;
        const nc = n - 1 - rr;
        rr = nr;
        cc = nc;
    }
    return [rr, cc];
}

function countFaceCenters(cube: NxNCube, face: FaceId): number {
    const n = cube.n;
    let count = 0;
    for (let r = 1; r <= n - 2; r++) {
        for (let c = 1; c <= n - 2; c++) {
            if (cube.get(face, r, c) === face) count++;
        }
    }
    return count;
}

function allSolvedFacesIntact(cube: NxNCube, solvedFaces: FaceId[]): boolean {
    const n = cube.n;
    const expected = (n - 2) * (n - 2);
    for (const f of solvedFaces) {
        if (countFaceCenters(cube, f) !== expected) return false;
    }
    return true;
}

function solveCenters(cube: NxNCube): void {
    const n = cube.n;
    const commTable = getCenterCommutators(n);
    const solveOrder: FaceId[] = ['U', 'D', 'F', 'B', 'L', 'R'];
    const totalCenterSlots = (n - 2) * (n - 2);

    const vertOuterInner = ['2R', "2R'", '2R2', '2L', "2L'", '2L2', '2F', "2F'", '2F2', '2B', "2B'", '2B2'];
    const vertSlices = n === 5
        ? [...vertOuterInner, 'M', "M'", 'M2', 'S', "S'", 'S2']
        : vertOuterInner;
    const horizOuterInner = ['2U', "2U'", '2U2', '2D', "2D'", '2D2'];
    const horizSlices = n === 5
        ? [...horizOuterInner, 'E', "E'", 'E2']
        : horizOuterInner;
    const horizHalves = n === 5 ? ['2U2', '2D2', 'E2'] : ['2U2', '2D2'];

    for (let fi = 0; fi < solveOrder.length - 1; fi++) {
        const dst = solveOrder[fi];
        const solvedFaces = solveOrder.slice(0, fi);
        const unsolvedFaces = solveOrder.slice(fi + 1);
        const unsolvedSet = new Set<FaceId>(unsolvedFaces);

        // Fast greedy multi-sticker bar insertions before falling back to single-sticker commutators
        let greedyGuard = 0;
        while (countFaceCenters(cube, dst) < totalCenterSlots && greedyGuard++ < 30) {
            const curScore = countFaceCenters(cube, dst);
            let bestSeq: string[] | null = null;
            let bestGain = 0;
            let bestRatio = 0;

            const tryCandidate = (seq: string[]) => {
                const t = cube.clone();
                t.apply(seq);
                if (!allSolvedFacesIntact(t, solvedFaces)) return;
                const gain = countFaceCenters(t, dst) - curScore;
                if (gain <= 0) return;
                const ratio = gain / seq.length;
                if (ratio > bestRatio || (ratio === bestRatio && gain > bestGain)) {
                    bestRatio = ratio;
                    bestGain = gain;
                    bestSeq = seq;
                }
            };

            if (dst === 'U' || dst === 'F') {
                // Direct 1-2 move inserts only use non-middle slices so 5x5 fixed centers (2,2) stay fixed
                const directSlices = dst === 'U' ? vertOuterInner : horizOuterInner;
                const setupFaces: Array<FaceId | null> = [null, dst, ...unsolvedFaces];
                for (const sf of setupFaces) {
                    const preOpts = sf ? [sf, `${sf}'`, `${sf}2`] : [''];
                    for (const pre of preOpts) {
                        for (const sl of directSlices) {
                            tryCandidate(pre ? [pre, sl] : [sl]);
                        }
                    }
                }
                // On 5x5 also allow 3-4 move insert-and-restore with M/S/E to place t-centers cleanly
                if (n === 5) {
                    const midSlices = dst === 'U' ? ['M', "M'", 'M2', 'S', "S'", 'S2'] : ['E', "E'", 'E2'];
                    const dstTurns = [dst, `${dst}'`, `${dst}2`];
                    for (const sf of [null, ...unsolvedFaces] as Array<FaceId | null>) {
                        const preOpts = sf ? [sf, `${sf}'`, `${sf}2`] : [''];
                        for (const pre of preOpts) {
                            for (const sl of midSlices) {
                                const slInv = invertMove(sl);
                                for (const dt of dstTurns) {
                                    tryCandidate(pre ? [pre, sl, dt, slInv] : [sl, dt, slInv]);
                                }
                            }
                        }
                    }
                }
            } else if (dst === 'D' || dst === 'B') {
                const slices = dst === 'D' ? vertSlices : horizSlices;
                const dstTurns = [dst, `${dst}'`, `${dst}2`];
                const setupFaces: Array<FaceId | null> = [null, ...unsolvedFaces];
                for (const sf of setupFaces) {
                    const preOpts = sf ? [sf, `${sf}'`, `${sf}2`] : [''];
                    for (const pre of preOpts) {
                        for (const sl of slices) {
                            const slInv = invertMove(sl);
                            for (const dt of dstTurns) {
                                tryCandidate(pre ? [pre, sl, dt, slInv] : [sl, dt, slInv]);
                            }
                        }
                    }
                }
            } else if (dst === 'L') {
                // Swap multi-sticker bars directly between L and R with 2U2/2D2/E2 while preserving U,D,F,B
                const rOpts = ['', 'R', "R'", 'R2'];
                const lTurns = ['L', "L'", 'L2'];
                for (const pre of rOpts) {
                    for (const sl of horizHalves) {
                        for (const lt of lTurns) {
                            tryCandidate(pre ? [pre, sl, lt, sl] : [sl, lt, sl]);
                        }
                    }
                }
            }

            if (bestSeq) {
                cube.apply(bestSeq);
            } else {
                break;
            }
        }

        // Exact Niklas commutator fallback for any remaining individual center stickers
        for (let r = 1; r <= n - 2; r++) {
            for (let c = 1; c <= n - 2; c++) {
                if (n === 5 && r === 2 && c === 2) continue;
                if (cube.get(dst, r, c) === dst) continue;

                const candidates = commTable.get(`${dst}:${r}:${c}`) || [];
                let bestComm: string[] | null = null;

                for (const comm of candidates) {
                    if (!unsolvedSet.has(comm.srcFace)) continue;

                    for (let rot = 0; rot < 4; rot++) {
                        const [origR, origC] = rotateCoordsCW(comm.srcR, comm.srcC, n, 4 - rot);
                        if (cube.get(comm.srcFace, origR, origC) === dst) {
                            const pre = rot === 1 ? [comm.srcFace] : rot === 2 ? [`${comm.srcFace}2`] : rot === 3 ? [`${comm.srcFace}'`] : [];
                            const full = [...pre, ...comm.moves];
                            if (!bestComm || full.length < bestComm.length) {
                                bestComm = full;
                            }
                            break;
                        }
                    }
                }

                if (!bestComm) {
                    throw new Error(
                        `Unable to solve center sticker at ${dst}(${r},${c}). The scanned cube colors may be invalid (wrong center color count).`
                    );
                }
                cube.apply(bestComm);
            }
        }
    }

    if (!cube.centersSolved()) {
        throw new Error('Centers could not be solved. Please check for misread center stickers.');
    }
}

interface StickerPos {
    face: FaceId;
    r: number;
    c: number;
}

interface EdgePieceSlot {
    a: StickerPos;
    b: StickerPos;
}

interface EdgeDef {
    name: EdgeName;
    /** Ordered from index 0 to n-3 (for 4x4: [0, 1]; for 5x5: [0, midge=1, 2]) */
    pieces: EdgePieceSlot[];
}

type EdgeName =
    | 'UF' | 'UR' | 'UB' | 'UL'
    | 'DF' | 'DR' | 'DB' | 'DL'
    | 'FR' | 'FL' | 'BR' | 'BL';

const EDGE_NAMES: readonly EdgeName[] = [
    'UF', 'UR', 'UB', 'UL',
    'DF', 'DR', 'DB', 'DL',
    'FR', 'FL', 'BR', 'BL',
] as const;

function buildEdgeDefs(n: number): Record<EdgeName, EdgeDef> {
    const last = n - 1;
    const range = (fn: (k: number) => EdgePieceSlot): EdgePieceSlot[] => {
        const arr: EdgePieceSlot[] = [];
        for (let k = 1; k <= n - 2; k++) arr.push(fn(k));
        return arr;
    };

    // Convention for E-slice edges (FR, FL, BR, BL): k=1 is TOP (row 1, U-adjacent), k=n-2 is BOTTOM (row n-2, D-adjacent)
    return {
        UF: { name: 'UF', pieces: range(k => ({ a: { face: 'U', r: last, c: k }, b: { face: 'F', r: 0, c: k } })) },
        UR: { name: 'UR', pieces: range(k => ({ a: { face: 'U', r: k, c: last }, b: { face: 'R', r: 0, c: last - k } })) },
        UB: { name: 'UB', pieces: range(k => ({ a: { face: 'U', r: 0, c: k }, b: { face: 'B', r: 0, c: last - k } })) },
        UL: { name: 'UL', pieces: range(k => ({ a: { face: 'U', r: k, c: 0 }, b: { face: 'L', r: 0, c: k } })) },

        DF: { name: 'DF', pieces: range(k => ({ a: { face: 'D', r: 0, c: k }, b: { face: 'F', r: last, c: k } })) },
        DR: { name: 'DR', pieces: range(k => ({ a: { face: 'D', r: k, c: last }, b: { face: 'R', r: last, c: k } })) },
        DB: { name: 'DB', pieces: range(k => ({ a: { face: 'D', r: last, c: k }, b: { face: 'B', r: last, c: last - k } })) },
        DL: { name: 'DL', pieces: range(k => ({ a: { face: 'D', r: k, c: 0 }, b: { face: 'L', r: last, c: last - k } })) },

        FR: { name: 'FR', pieces: range(k => ({ a: { face: 'F', r: k, c: last }, b: { face: 'R', r: k, c: 0 } })) },
        FL: { name: 'FL', pieces: range(k => ({ a: { face: 'F', r: k, c: 0 }, b: { face: 'L', r: k, c: last } })) },
        BR: { name: 'BR', pieces: range(k => ({ a: { face: 'B', r: k, c: 0 }, b: { face: 'R', r: k, c: last } })) },
        BL: { name: 'BL', pieces: range(k => ({ a: { face: 'B', r: k, c: last }, b: { face: 'L', r: k, c: 0 } })) },
    };
}

function getPieceColors(cube: NxNCube, slot: EdgePieceSlot): [FaceId, FaceId] {
    return [cube.get(slot.a.face, slot.a.r, slot.a.c), cube.get(slot.b.face, slot.b.r, slot.b.c)];
}

function edgeColorKey(c1: FaceId, c2: FaceId): string {
    return c1 < c2 ? `${c1}${c2}` : `${c2}${c1}`;
}

function isEdgePaired(cube: NxNCube, edge: EdgeDef): boolean {
    const [a0, b0] = getPieceColors(cube, edge.pieces[0]);
    for (let i = 1; i < edge.pieces.length; i++) {
        const [ai, bi] = getPieceColors(cube, edge.pieces[i]);
        if (ai !== a0 || bi !== b0) return false;
    }
    return true;
}

function getUnpairedEdges(cube: NxNCube, defs: Record<EdgeName, EdgeDef>): EdgeName[] {
    return EDGE_NAMES.filter(name => !isEdgePaired(cube, defs[name]));
}

const EDGE_FACES: Record<EdgeName, [FaceId, FaceId]> = {
    UF: ['U', 'F'], UR: ['U', 'R'], UB: ['U', 'B'], UL: ['U', 'L'],
    DF: ['D', 'F'], DR: ['D', 'R'], DB: ['D', 'B'], DL: ['D', 'L'],
    FR: ['F', 'R'], FL: ['F', 'L'], BR: ['B', 'R'], BL: ['B', 'L'],
};

const OUTER_MOVES: readonly string[] = [
    'U', "U'", 'U2', 'D', "D'", 'D2',
    'F', "F'", 'F2', 'B', "B'", 'B2',
    'L', "L'", 'L2', 'R', "R'", 'R2',
];

interface OrientedEdge {
    slot: EdgeName;
    flip: 0 | 1;
}

function buildEdgeSlotTransitions(): Map<string, Record<EdgeName, OrientedEdge>> {
    const c = new NxNCube(3);
    const defs3 = buildEdgeDefs(3);
    const map = new Map<string, Record<EdgeName, OrientedEdge>>();

    for (const m of OUTER_MOVES) {
        const test = c.clone();
        test.move(m);
        const trans = {} as Record<EdgeName, OrientedEdge>;
        for (const dst of EDGE_NAMES) {
            const [ca, cb] = getPieceColors(test, defs3[dst].pieces[0]);
            const key = edgeColorKey(ca, cb);
            const src = EDGE_NAMES.find(e => {
                const [f1, f2] = EDGE_FACES[e];
                return edgeColorKey(f1, f2) === key;
            })!;
            const [sf1] = EDGE_FACES[src];
            const flip: 0 | 1 = ca === sf1 ? 0 : 1;
            trans[src] = { slot: dst, flip };
        }
        map.set(m, trans);
    }
    return map;
}

const EDGE_TRANSITIONS = buildEdgeSlotTransitions();

/**
 * Finds the shortest sequence of outer moves (0..4 moves) that moves edge `from`
 * to `to` (optionally with a specific orientation flip 0 or 1) without moving `protectedEdges`.
 */
function findEdgeMoveSeq(
    from: EdgeName,
    to: EdgeName,
    protectedEdges: EdgeName[],
    wantFlip?: 0 | 1
): string[] {
    if (from === to && (wantFlip === undefined || wantFlip === 0)) return [];

    const forbiddenFaces = new Set<FaceId>();
    for (const pe of protectedEdges) {
        forbiddenFaces.add(EDGE_FACES[pe][0]);
        forbiddenFaces.add(EDGE_FACES[pe][1]);
    }
    const allowedMoves = OUTER_MOVES.filter(m => !forbiddenFaces.has(m[0] as FaceId));

    const stateKey = (s: EdgeName, f: 0 | 1) => `${s}:${f}`;
    const visited = new Set<string>([stateKey(from, 0)]);
    const queue: Array<{ pos: EdgeName; flip: 0 | 1; path: string[] }> = [{ pos: from, flip: 0, path: [] }];

    while (queue.length > 0) {
        const { pos, flip, path } = queue.shift()!;
        if (path.length >= 4) continue;

        for (const m of allowedMoves) {
            const step = EDGE_TRANSITIONS.get(m)![pos];
            const nextFlip = (flip ^ step.flip) as 0 | 1;
            if (step.slot === to && (wantFlip === undefined || nextFlip === wantFlip)) {
                return [...path, m];
            }
            const k = stateKey(step.slot, nextFlip);
            if (!visited.has(k)) {
                visited.add(k);
                queue.push({ pos: step.slot, flip: nextFlip, path: [...path, m] });
            }
        }
    }

    if (wantFlip !== undefined) return [];
    throw new Error(`Could not move edge ${from} to ${to} while protecting ${protectedEdges.join(',')}`);
}

// Finds the cheapest unpaired buffer replacement for FR using U-layer slots:
// UF -> R U' R', UB -> R U R', UL -> R U2 R'
function findBestBufferReplaceFR(cube: NxNCube, defs: Record<EdgeName, EdgeDef>): { setup: string[]; replace: string[] } {
    const candidates = getUnpairedEdges(cube, defs).filter(e => e !== 'FR' && e !== 'FL');
    const targets: Array<{ slot: EdgeName; replace: string[] }> = [
        { slot: 'UF', replace: ['R', "U'", "R'"] },
        { slot: 'UB', replace: ['R', 'U', "R'"] },
        { slot: 'UL', replace: ['R', 'U2', "R'"] },
    ];
    let best: { setup: string[]; replace: string[] } | null = null;
    for (const buf of candidates) {
        for (const t of targets) {
            const setup = findEdgeMoveSeq(buf, t.slot, ['FR', 'FL']);
            if (!best || setup.length < best.setup.length) {
                best = { setup, replace: t.replace };
                if (setup.length === 0) return best;
            }
        }
    }
    return best!;
}
const FLIP_FR = ['R', 'U', "R'", 'F', "R'", "F'", 'R'];
const FLIP_FL = ["L'", "U'", 'L', "F'", 'L', 'F', "L'"];
const OLL_PARITY_UF = ['Rw2', 'B2', 'U2', 'Lw', 'U2', "Rw'", 'U2', 'Rw', 'U2', 'F2', 'Rw', 'F2', "Lw'", 'B2', 'Rw2'];
const PLL_PARITY_UF_UB = ['2R2', 'U2', '2R2', 'Uw2', '2R2', '2U2'];

function countMatchedWings(cube: NxNCube, defs: Record<EdgeName, EdgeDef>): number {
    let count = 0;
    for (const name of EDGE_NAMES) {
        const pieces = defs[name].pieces;
        if (cube.n === 4) {
            if (isEdgePaired(cube, defs[name])) count += 2;
        } else {
            // 5x5: count how many outer wings match the midge (pieces[1]) in exact orientation
            const [ma, mb] = getPieceColors(cube, pieces[1]);
            const [t0, t1] = getPieceColors(cube, pieces[0]);
            const [b0, b1] = getPieceColors(cube, pieces[2]);
            if (t0 === ma && t1 === mb) count++;
            if (b0 === ma && b1 === mb) count++;
        }
    }
    return count;
}

function pairEdges4x4(cube: NxNCube, defs: Record<EdgeName, EdgeDef>): void {
    let guard = 0;
    while (guard++ < 40) {
        const unpaired = getUnpairedEdges(cube, defs);
        if (unpaired.length === 0) return;

        if (unpaired.length === 2) {
            const [e1] = unpaired;
            cube.apply(findEdgeMoveSeq(e1, 'FR', []));
            const rem = getUnpairedEdges(cube, defs).filter(e => e !== 'FR');
            cube.apply(findEdgeMoveSeq(rem[0], 'FL', ['FR']));

            const test = cube.clone();
            test.apply(["2U'", ...FLIP_FR, '2U']);
            if (getUnpairedEdges(test, defs).length === 0) {
                cube.apply(["2U'", ...FLIP_FR, '2U']);
                return;
            }
            cube.apply(FLIP_FR);
            cube.apply(["2U'", ...FLIP_FR, '2U']);
            if (getUnpairedEdges(cube, defs).length === 0) return;
            throw new Error('4x4 L2E pairing failed. The cube state may be physically invalid.');
        }

        // Prefer an unpaired edge already at FR to save setup moves
        const targetEdge = unpaired.includes('FR') ? 'FR' : unpaired[0];
        cube.apply(findEdgeMoveSeq(targetEdge, 'FR', []));

        const [tbA, tbB] = getPieceColors(cube, defs.FR.pieces[1]);
        const targetKey = edgeColorKey(tbA, tbB);

        let matchEdge: EdgeName | null = null;
        for (const name of EDGE_NAMES) {
            if (name === 'FR') continue;
            for (const p of defs[name].pieces) {
                const [pa, pb] = getPieceColors(cube, p);
                if (edgeColorKey(pa, pb) === targetKey) {
                    matchEdge = name;
                    break;
                }
            }
            if (matchEdge) break;
        }

        if (!matchEdge) {
            const other = getUnpairedEdges(cube, defs).find(e => e !== 'FR')!;
            cube.apply(findEdgeMoveSeq(other, 'FL', ['FR']));
            cube.apply(["2U'", ...FLIP_FR, '2U']);
            continue;
        }

        // Try bringing matchEdge to FL in either orientation (0 or 1) via short outer moves (1..3 moves, no 7-move flip!)
        const seq0 = findEdgeMoveSeq(matchEdge, 'FL', ['FR'], 0);
        const seq1 = findEdgeMoveSeq(matchEdge, 'FL', ['FR'], 1);
        const flOptions: string[][] = [];
        if (seq0.length > 0 || matchEdge === 'FL') flOptions.push(seq0);
        if (seq1.length > 0) flOptions.push(seq1);
        flOptions.sort((a, b) => a.length - b.length);

        let pairedMove: { flSetup: string[]; slice: string; inv: string } | null = null;
        for (const flSetup of flOptions) {
            const t = cube.clone();
            t.apply(flSetup);
            t.move("2U'");
            if (isEdgePaired(t, defs.FR)) {
                pairedMove = { flSetup, slice: "2U'", inv: '2U' };
                break;
            }
        }

        if (pairedMove) {
            cube.apply(pairedMove.flSetup);
            const { setup, replace } = findBestBufferReplaceFR(cube, defs);
            cube.apply(setup);
            cube.apply([pairedMove.slice, ...replace, pairedMove.inv]);
            continue;
        }

        // If neither FL orientation aligns with 2U', flip FR and try 2D with shortest FL orientation
        cube.apply(FLIP_FR);
        for (const flSetup of flOptions) {
            const t = cube.clone();
            t.apply(flSetup);
            t.move('2D');
            if (isEdgePaired(t, defs.FR)) {
                cube.apply(flSetup);
                const { setup, replace } = findBestBufferReplaceFR(cube, defs);
                cube.apply(setup);
                cube.apply(['2D', ...replace, "2D'"]);
                pairedMove = { flSetup, slice: '2D', inv: "2D'" };
                break;
            }
        }
        if (!pairedMove) {
            // Fallback with FLIP_FL if matchEdge was already at FL and needed a flip
            cube.apply(findEdgeMoveSeq(matchEdge, 'FL', ['FR']));
            cube.apply(FLIP_FL);
            const { setup, replace } = findBestBufferReplaceFR(cube, defs);
            cube.apply(setup);
            cube.apply(['2D', ...replace, "2D'"]);
        }
    }

    throw new Error('4x4 edge pairing did not converge. The scanned cube state may be invalid.');
}

function pairEdges5x5(cube: NxNCube, defs: Record<EdgeName, EdgeDef>): void {
    let guard = 0;
    while (guard++ < 80) {
        const unpaired = getUnpairedEdges(cube, defs);
        if (unpaired.length === 0) return;

        if (unpaired.length === 1) {
            cube.apply(findEdgeMoveSeq(unpaired[0], 'UF', []));
            cube.apply(OLL_PARITY_UF);
            if (getUnpairedEdges(cube, defs).length === 0) return;
            throw new Error('5x5 single-edge parity failed. The scanned cube state may be invalid.');
        }

        if (unpaired.length === 2) {
            const [e1] = unpaired;
            cube.apply(findEdgeMoveSeq(e1, 'FR', []));
            const rem = getUnpairedEdges(cube, defs).filter(e => e !== 'FR');
            cube.apply(findEdgeMoveSeq(rem[0], 'FL', ['FR']));

            const [fmA, fmB] = getPieceColors(cube, defs.FR.pieces[1]);
            const frMidgeKey = edgeColorKey(fmA, fmB);
            const [ftA, ftB] = getPieceColors(cube, defs.FR.pieces[0]);
            const [fbA, fbB] = getPieceColors(cube, defs.FR.pieces[2]);
            const frHasOwnWingsOnly =
                edgeColorKey(ftA, ftB) === frMidgeKey && edgeColorKey(fbA, fbB) === frMidgeKey;

            if (frHasOwnWingsOnly) {
                cube.apply(findEdgeMoveSeq('FR', 'UF', []));
                cube.apply(OLL_PARITY_UF);
                continue;
            }

            const baseScore = countMatchedWings(cube, defs);
            const candidates: string[][] = [
                ["2U'", ...FLIP_FR, '2U'],
                ['2D', ...FLIP_FR, "2D'"],
                [...FLIP_FL, "2U'", ...FLIP_FR, '2U'],
                [...FLIP_FL, '2D', ...FLIP_FR, "2D'"],
                [...FLIP_FR, "2U'", ...FLIP_FR, '2U'],
                [...FLIP_FR, '2D', ...FLIP_FR, "2D'"],
                [...FLIP_FL, ...FLIP_FR, "2U'", ...FLIP_FR, '2U'],
                [...FLIP_FL, ...FLIP_FR, '2D', ...FLIP_FR, "2D'"],
                ["2U'", '2D', ...FLIP_FR, "2D'", '2U'],
                [...FLIP_FL, "2U'", '2D', ...FLIP_FR, "2D'", '2U'],
            ];

            let bestSeq: string[] | null = null;
            let bestScore = baseScore;
            for (const seq of candidates) {
                const t = cube.clone();
                t.apply(seq);
                const s = countMatchedWings(t, defs);
                if (s > bestScore) {
                    bestScore = s;
                    bestSeq = seq;
                }
            }

            if (bestSeq) {
                cube.apply(bestSeq);
                continue;
            }

            cube.apply(findEdgeMoveSeq('FR', 'UF', []));
            cube.apply(OLL_PARITY_UF);
            continue;
        }

        // Pick an unpaired edge with 1 matched wing first (finishing a tredge in 1 step prevents ping-ponging)
        const countEdgeMatches = (e: EdgeName) => {
            const [ea, eb] = getPieceColors(cube, defs[e].pieces[1]);
            const [t0, t1] = getPieceColors(cube, defs[e].pieces[0]);
            const [b0, b1] = getPieceColors(cube, defs[e].pieces[2]);
            return (t0 === ea && t1 === eb ? 1 : 0) + (b0 === ea && b1 === eb ? 1 : 0);
        };
        const targetEdge = unpaired
            .slice()
            .sort((a, b) => {
                const diff = countEdgeMatches(b) - countEdgeMatches(a);
                if (diff !== 0) return diff;
                if (a === 'FR') return -1;
                if (b === 'FR') return 1;
                return 0;
            })[0];
        cube.apply(findEdgeMoveSeq(targetEdge, 'FR', []));
        const [mA, mB] = getPieceColors(cube, defs.FR.pieces[1]);
        const midgeKey = edgeColorKey(mA, mB);

        let matchEdge: EdgeName | null = null;
        for (const name of EDGE_NAMES) {
            if (name === 'FR') continue;
            for (const idx of [0, 2]) {
                const [pa, pb] = getPieceColors(cube, defs[name].pieces[idx]);
                if (edgeColorKey(pa, pb) === midgeKey) {
                    matchEdge = name;
                    break;
                }
            }
            if (matchEdge) break;
        }

        if (!matchEdge) {
            cube.apply(findEdgeMoveSeq('FR', 'UF', []));
            cube.apply(OLL_PARITY_UF);
            continue;
        }

        // Try oriented 1..3-move FL placements first to avoid 7-move FLIP_FL / FLIP_FR
        const seq0 = findEdgeMoveSeq(matchEdge, 'FL', ['FR'], 0);
        const seq1 = findEdgeMoveSeq(matchEdge, 'FL', ['FR'], 1);
        const flSetups: string[][] = [];
        if (seq0.length > 0 || matchEdge === 'FL') flSetups.push(seq0);
        if (seq1.length > 0) flSetups.push(seq1);
        if (flSetups.length === 0) flSetups.push(findEdgeMoveSeq(matchEdge, 'FL', ['FR']));
        flSetups.sort((a, b) => a.length - b.length);

        type EdgeChoice = { pre: string[]; slice: string; inv: string };
        let chosen: EdgeChoice | null = null;

        const preFRChoices: string[][] = [[], FLIP_FR];
        for (const preFR of preFRChoices) {
            for (const flSetup of flSetups) {
                for (const extraFL of [[], FLIP_FL]) {
                    const pre = [...flSetup, ...preFR, ...extraFL];
                    if (chosen !== null && pre.length >= chosen.pre.length) continue;

                    const tPre = cube.clone();
                    tPre.apply(pre);
                    const [nmA, nmB] = getPieceColors(tPre, defs.FR.pieces[1]);
                    const [ntA, ntB] = getPieceColors(tPre, defs.FR.pieces[0]);
                    const [nbA, nbB] = getPieceColors(tPre, defs.FR.pieces[2]);
                    const tMatched = ntA === nmA && ntB === nmB;
                    const bMatched = nbA === nmA && nbB === nmB;

                    const slices: Array<{ slice: string; inv: string; slotIdx: 0 | 2 }> = [];
                    if (!tMatched) slices.push({ slice: "2U'", inv: '2U', slotIdx: 0 });
                    if (!bMatched) slices.push({ slice: '2D', inv: "2D'", slotIdx: 2 });

                    for (const s of slices) {
                        const t = tPre.clone();
                        t.move(s.slice);
                        const [na, nb] = getPieceColors(t, defs.FR.pieces[s.slotIdx]);
                        if (na === nmA && nb === nmB) {
                            chosen = { pre, slice: s.slice, inv: s.inv };
                            break;
                        }
                    }
                }
            }
            if (chosen !== null && (chosen as EdgeChoice).pre.length <= 3) break;
        }

        const picked = chosen as EdgeChoice | null;
        if (picked) {
            cube.apply(picked.pre);
            const { setup, replace } = findBestBufferReplaceFR(cube, defs);
            cube.apply(setup);
            cube.apply([picked.slice, ...replace, picked.inv]);
        } else {
            cube.apply(findEdgeMoveSeq(matchEdge, 'FL', ['FR']));
            cube.apply(["2U'", ...FLIP_FR, '2U']);
        }
    }

    throw new Error('5x5 edge pairing did not converge. The scanned cube state may be invalid.');
}

// Extract 3x3 facelet string in cubejs Kociemba order: U, R, F, D, L, B (54 uppercase chars)
function extract3x3StateCubejs(cube: NxNCube): string {
    const n = cube.n;
    const mid = Math.floor(n / 2);
    const last = n - 1;
    const order: FaceId[] = ['U', 'R', 'F', 'D', 'L', 'B'];
    const sampleRows = [0, 1, last];
    const sampleCols = [0, 1, last];
    const out: string[] = [];

    for (const f of order) {
        for (let r = 0; r < 3; r++) {
            for (let c = 0; c < 3; c++) {
                const sr = r === 1 && c === 1 ? mid : sampleRows[r];
                const sc = r === 1 && c === 1 ? mid : sampleCols[c];
                out.push(cube.get(f, sr, sc));
            }
        }
    }
    return out.join('');
}

function check3x3Parities(cube: NxNCube, defs: Record<EdgeName, EdgeDef>): {
    eoParity: number;
    permParityMismatch: boolean;
} {
    const n = cube.n;
    const last = n - 1;
    const edgePerm: number[] = [];
    let eoSum = 0;

    for (let i = 0; i < EDGE_NAMES.length; i++) {
        const name = EDGE_NAMES[i];
        const [ca, cb] = getPieceColors(cube, defs[name].pieces[0]);
        const key = edgeColorKey(ca, cb);
        const homeIdx = EDGE_NAMES.findIndex(e => {
            const [f1, f2] = EDGE_FACES[e];
            return edgeColorKey(f1, f2) === key;
        });
        if (homeIdx === -1) {
            throw new Error(`Invalid reduced edge colors (${ca}, ${cb}) at ${name}.`);
        }
        edgePerm.push(homeIdx);

        const isUDEdge = ca === 'U' || ca === 'D' || cb === 'U' || cb === 'D';
        const good = isUDEdge
            ? (ca === 'U' || ca === 'D')
            : (ca === 'F' || ca === 'B');
        if (!good) eoSum++;
    }

    const cornerSlots: Array<{ name: string; home: [FaceId, FaceId, FaceId]; pos: [StickerPos, StickerPos, StickerPos] }> = [
        { name: 'URF', home: ['U', 'R', 'F'], pos: [{ face: 'U', r: last, c: last }, { face: 'R', r: 0, c: 0 }, { face: 'F', r: 0, c: last }] },
        { name: 'UFL', home: ['U', 'F', 'L'], pos: [{ face: 'U', r: last, c: 0 }, { face: 'F', r: 0, c: 0 }, { face: 'L', r: 0, c: last }] },
        { name: 'ULB', home: ['U', 'L', 'B'], pos: [{ face: 'U', r: 0, c: 0 }, { face: 'L', r: 0, c: 0 }, { face: 'B', r: 0, c: last }] },
        { name: 'UBR', home: ['U', 'B', 'R'], pos: [{ face: 'U', r: 0, c: last }, { face: 'B', r: 0, c: 0 }, { face: 'R', r: 0, c: last }] },
        { name: 'DFR', home: ['D', 'F', 'R'], pos: [{ face: 'D', r: 0, c: last }, { face: 'F', r: last, c: last }, { face: 'R', r: last, c: 0 }] },
        { name: 'DLF', home: ['D', 'L', 'F'], pos: [{ face: 'D', r: 0, c: 0 }, { face: 'L', r: last, c: last }, { face: 'F', r: last, c: 0 }] },
        { name: 'DBL', home: ['D', 'B', 'L'], pos: [{ face: 'D', r: last, c: 0 }, { face: 'B', r: last, c: last }, { face: 'L', r: last, c: 0 }] },
        { name: 'DRB', home: ['D', 'R', 'B'], pos: [{ face: 'D', r: last, c: last }, { face: 'R', r: last, c: last }, { face: 'B', r: last, c: 0 }] },
    ];

    const cornerKey = (a: FaceId, b: FaceId, c: FaceId) => [a, b, c].sort().join('');
    const homeCornerKeys = cornerSlots.map(cs => cornerKey(cs.home[0], cs.home[1], cs.home[2]));

    const cornerPerm: number[] = [];
    for (const cs of cornerSlots) {
        const c0 = cube.get(cs.pos[0].face, cs.pos[0].r, cs.pos[0].c);
        const c1 = cube.get(cs.pos[1].face, cs.pos[1].r, cs.pos[1].c);
        const c2 = cube.get(cs.pos[2].face, cs.pos[2].r, cs.pos[2].c);
        const k = cornerKey(c0, c1, c2);
        const homeIdx = homeCornerKeys.indexOf(k);
        if (homeIdx === -1) {
            throw new Error(`Invalid corner colors (${c0},${c1},${c2}) at ${cs.name}.`);
        }
        cornerPerm.push(homeIdx);
    }

    const permParity = (arr: number[]): number => {
        let inv = 0;
        for (let i = 0; i < arr.length; i++) {
            for (let j = i + 1; j < arr.length; j++) {
                if (arr[i] > arr[j]) inv++;
            }
        }
        return inv % 2;
    };

    const ePar = permParity(edgePerm);
    const cPar = permParity(cornerPerm);

    return {
        eoParity: eoSum % 2,
        permParityMismatch: ePar !== cPar,
    };
}

function solveReduced3x3(cube: NxNCube, defs: Record<EdgeName, EdgeDef>): void {
    if (cube.n === 4) {
        const { eoParity } = check3x3Parities(cube, defs);
        if (eoParity !== 0) {
            cube.apply(OLL_PARITY_UF);
        }
        const { permParityMismatch } = check3x3Parities(cube, defs);
        if (permParityMismatch) {
            cube.apply(PLL_PARITY_UF_UB);
        }
    }

    ensureCubejsInit();
    const state3x3 = extract3x3StateCubejs(cube);
    const c3 = Cube.fromString(state3x3);
    const rawSolution = c3.solve();
    if (typeof rawSolution !== 'string') {
        throw new Error('3x3 reduction stage failed. Please inspect the scanned cube stickers for errors.');
    }

    const moves3x3 = rawSolution.trim().split(/\s+/).filter(Boolean);
    cube.apply(moves3x3);
}

export interface FaceStateInput {
    front: string | null;
    right: string | null;
    up: string | null;
    down: string | null;
    left: string | null;
    back: string | null;
}

export function solveBigCube(n: 4 | 5, stateObj: FaceStateInput): string {
    const { front, right, up, down, left, back } = stateObj;
    if (!front || !right || !up || !down || !left || !back) {
        throw new Error(`All 6 faces must be scanned before solving a ${n}x${n} cube.`);
    }

    const expectedLen = n * n;
    const faces = { up, down, front, back, left, right };
    for (const [name, str] of Object.entries(faces)) {
        if (str.length !== expectedLen) {
            throw new Error(`Face "${name}" has ${str.length} stickers, expected ${expectedLen}.`);
        }
    }

    const isAlreadySolved = Object.values(faces).every(
        f => f.split('').every(ch => ch === f[0])
    );
    if (isAlreadySolved) {
        return 'The cube is already solved!';
    }

    const counts: Record<string, number> = {};
    for (const str of Object.values(faces)) {
        for (const ch of str.toLowerCase()) {
            counts[ch] = (counts[ch] || 0) + 1;
        }
    }
    const countValues = Object.values(counts);
    if (countValues.length !== 6 || countValues.some(v => v !== expectedLen)) {
        throw new Error(
            `Invalid sticker color counts for ${n}x${n} cube (each of the 6 colors must appear exactly ${expectedLen} times). Please inspect and fix any misread stickers.`
        );
    }

    const initial = NxNCube.fromFaceStrings(n, faces);
    const working = initial.clone();

    solveCenters(working);

    const defs = buildEdgeDefs(n);
    if (n === 4) {
        pairEdges4x4(working, defs);
    } else {
        pairEdges5x5(working, defs);
    }

    solveReduced3x3(working, defs);

    const simplified = simplifyMoves(working.history);

    const verify = initial.clone();
    verify.apply(simplified);
    if (!verify.isSolved()) {
        throw new Error(
            `The scanned ${n}x${n} cube configuration is physically impossible (e.g., twisted corner or swapped stickers). Please check the highlighted stickers and correct any misreads.`
        );
    }

    if (simplified.length === 0) {
        return 'The cube is already solved!';
    }

    return simplified.join(' ');
}
