export type FaceId = 'U' | 'D' | 'F' | 'B' | 'L' | 'R';

export const FACES: readonly FaceId[] = ['U', 'D', 'F', 'B', 'L', 'R'] as const;

export const FACE_INDEX: Record<FaceId, number> = {
    U: 0,
    D: 1,
    F: 2,
    B: 3,
    L: 4,
    R: 5,
};

// App color scheme: U=y, D=w, F=r, B=o, L=b, R=g
export const COLOR_TO_FACE: Record<string, FaceId> = {
    y: 'U',
    w: 'D',
    r: 'F',
    o: 'B',
    b: 'L',
    g: 'R',
    u: 'U',
    d: 'D',
    f: 'F',
    l: 'L',
};

export const FACE_TO_COLOR: Record<FaceId, string> = {
    U: 'y',
    D: 'w',
    F: 'r',
    B: 'o',
    L: 'b',
    R: 'g',
};

interface Vec3 {
    x: number;
    y: number;
    z: number;
}

interface FaceBasis {
    normal: Vec3;
    right: Vec3; // +col direction
    down: Vec3;  // +row direction
}

const FACE_BASIS: Record<FaceId, FaceBasis> = {
    F: { normal: { x: 0, y: 0, z: 1 }, right: { x: 1, y: 0, z: 0 }, down: { x: 0, y: -1, z: 0 } },
    B: { normal: { x: 0, y: 0, z: -1 }, right: { x: -1, y: 0, z: 0 }, down: { x: 0, y: -1, z: 0 } },
    R: { normal: { x: 1, y: 0, z: 0 }, right: { x: 0, y: 0, z: -1 }, down: { x: 0, y: -1, z: 0 } },
    L: { normal: { x: -1, y: 0, z: 0 }, right: { x: 0, y: 0, z: 1 }, down: { x: 0, y: -1, z: 0 } },
    U: { normal: { x: 0, y: 1, z: 0 }, right: { x: 1, y: 0, z: 0 }, down: { x: 0, y: 0, z: 1 } },
    D: { normal: { x: 0, y: -1, z: 0 }, right: { x: 1, y: 0, z: 0 }, down: { x: 0, y: 0, z: -1 } },
};

function rotCW(v: Vec3, axis: Vec3): Vec3 {
    const dot = axis.x * v.x + axis.y * v.y + axis.z * v.z;
    const cx = axis.y * v.z - axis.z * v.y;
    const cy = axis.z * v.x - axis.x * v.z;
    const cz = axis.x * v.y - axis.y * v.x;
    return {
        x: dot * axis.x - cx,
        y: dot * axis.y - cy,
        z: dot * axis.z - cz,
    };
}

// perm[destIdx] = srcIdx
const permCache = new Map<number, Map<string, Int16Array>>();

function getPermutations(n: number): Map<string, Int16Array> {
    const cached = permCache.get(n);
    if (cached) return cached;

    const total = 6 * n * n;
    const map = new Map<string, Int16Array>();

    const keyOf = (pos: Vec3, norm: Vec3) =>
        `${pos.x},${pos.y},${pos.z}|${norm.x},${norm.y},${norm.z}`;

    const coordToIdx = new Map<string, number>();
    const idxToCoord: Array<{ pos: Vec3; norm: Vec3 }> = new Array(total);

    for (const f of FACES) {
        const fi = FACE_INDEX[f];
        const b = FACE_BASIS[f];
        for (let r = 0; r < n; r++) {
            const dv = 2 * r - (n - 1);
            for (let c = 0; c < n; c++) {
                const du = 2 * c - (n - 1);
                const pos: Vec3 = {
                    x: b.normal.x * n + b.right.x * du + b.down.x * dv,
                    y: b.normal.y * n + b.right.y * du + b.down.y * dv,
                    z: b.normal.z * n + b.right.z * du + b.down.z * dv,
                };
                const idx = fi * n * n + r * n + c;
                idxToCoord[idx] = { pos, norm: b.normal };
                coordToIdx.set(keyOf(pos, b.normal), idx);
            }
        }
    }

    const buildLayerPerm = (face: FaceId, layers: number[]): Int16Array => {
        const axis = FACE_BASIS[face].normal;
        const allowedDots = new Set<number>();
        for (const d of layers) {
            if (d === 0) allowedDots.add(n);
            if (d === n - 1) allowedDots.add(-n);
            allowedDots.add((n - 1) - 2 * d);
        }

        const perm = new Int16Array(total);
        for (let i = 0; i < total; i++) perm[i] = i;

        for (let srcIdx = 0; srcIdx < total; srcIdx++) {
            const { pos, norm } = idxToCoord[srcIdx];
            const dot = pos.x * axis.x + pos.y * axis.y + pos.z * axis.z;
            if (!allowedDots.has(dot)) continue;

            const newPos = rotCW(pos, axis);
            const newNorm = rotCW(norm, axis);
            const destIdx = coordToIdx.get(keyOf(newPos, newNorm));
            if (destIdx === undefined) {
                throw new Error(`Internal geometry error building move for ${face}`);
            }
            perm[destIdx] = srcIdx;
        }
        return perm;
    };

    const compose = (p1: Int16Array, p2: Int16Array): Int16Array => {
        const out = new Int16Array(total);
        for (let i = 0; i < total; i++) out[i] = p1[p2[i]];
        return out;
    };

    const registerBase = (name: string, cw: Int16Array) => {
        const half = compose(cw, cw);
        const ccw = compose(half, cw);
        map.set(name, cw);
        map.set(`${name}2`, half);
        map.set(`${name}'`, ccw);
    };

    for (const f of FACES) {
        registerBase(f, buildLayerPerm(f, [0]));
        registerBase(`${f}w`, buildLayerPerm(f, [0, 1]));
        registerBase(`2${f}`, buildLayerPerm(f, [1]));
    }

    if (n % 2 === 1) {
        const mid = Math.floor(n / 2);
        registerBase('M', buildLayerPerm('L', [mid]));
        registerBase('E', buildLayerPerm('D', [mid]));
        registerBase('S', buildLayerPerm('F', [mid]));
    }

    const allLayers = Array.from({ length: n }, (_, i) => i);
    registerBase('x', buildLayerPerm('R', allLayers));
    registerBase('y', buildLayerPerm('U', allLayers));
    registerBase('z', buildLayerPerm('F', allLayers));

    permCache.set(n, map);
    return map;
}

/**
 * Expands inner-slice moves (2R, 2L, 2U, 2D, 2F, 2B) into standard WCA
 * outer + wide moves (e.g. 2R -> Rw R') so output works everywhere.
 */
export function expandToWideMoves(moves: string[]): string[] {
    const out: string[] = [];
    for (const m of moves) {
        const match = m.match(/^2([UDFBLR])('|2)?$/);
        if (!match) {
            out.push(m);
            continue;
        }
        const f = match[1];
        const mod = match[2] || '';
        if (mod === '') {
            out.push(`${f}w`, `${f}'`);
        } else if (mod === "'") {
            out.push(`${f}w'`, f);
        } else {
            out.push(`${f}w2`, `${f}2`);
        }
    }
    return out;
}

/**
 * Simplifies a sequence of moves by merging consecutive turns on the same
 * face+layer (e.g. R R -> R2, R R' -> cancel, Rw Rw Rw -> Rw').
 * Also commutes adjacent moves on opposite faces of the same axis (e.g. R L R' -> L).
 */
export function simplifyMoves(rawMoves: string[]): string[] {
    const parseMove = (m: string): { base: string; axis: number; turns: number } | null => {
        const match = m.trim().match(/^([2]?[UDFBLR]w?|[MESxyz])('|2)?$/);
        if (!match) return null;
        const base = match[1];
        const mod = match[2] || '';
        const turns = mod === '' ? 1 : mod === '2' ? 2 : 3;
        const faceChar = base.replace(/^2/, '').replace(/w$/, '');
        const axis =
            faceChar === 'U' || faceChar === 'D' || faceChar === 'E' || faceChar === 'y' ? 0 :
            faceChar === 'F' || faceChar === 'B' || faceChar === 'S' || faceChar === 'z' ? 1 : 2;
        return { base, axis, turns };
    };

    const formatMove = (base: string, turns: number): string | null => {
        const t = ((turns % 4) + 4) % 4;
        if (t === 0) return null;
        if (t === 1) return base;
        if (t === 2) return `${base}2`;
        return `${base}'`;
    };

    const stack: Array<{ base: string; axis: number; turns: number }> = [];

    for (const raw of rawMoves) {
        const parsed = parseMove(raw);
        if (!parsed) continue;

        let merged = false;
        for (let i = stack.length - 1; i >= 0; i--) {
            if (stack[i].axis !== parsed.axis) break;
            if (stack[i].base === parsed.base) {
                const nt = (stack[i].turns + parsed.turns) % 4;
                if (nt === 0) {
                    stack.splice(i, 1);
                } else {
                    stack[i].turns = nt;
                }
                merged = true;
                break;
            }
        }
        if (!merged) {
            stack.push(parsed);
        }
    }

    const res: string[] = [];
    for (const item of stack) {
        const formatted = formatMove(item.base, item.turns);
        if (formatted) res.push(formatted);
    }
    return res;
}

export class NxNCube {
    readonly n: number;
    readonly state: FaceId[];
    readonly history: string[] = [];
    private readonly perms: Map<string, Int16Array>;
    private readonly scratch: FaceId[];

    constructor(n: number, initialState?: FaceId[]) {
        this.n = n;
        this.perms = getPermutations(n);
        const total = 6 * n * n;
        this.scratch = new Array<FaceId>(total);
        if (initialState) {
            if (initialState.length !== total) {
                throw new Error(`Expected ${total} stickers for ${n}x${n} cube, got ${initialState.length}`);
            }
            this.state = [...initialState];
        } else {
            this.state = new Array<FaceId>(total);
            for (const f of FACES) {
                const start = FACE_INDEX[f] * n * n;
                this.state.fill(f, start, start + n * n);
            }
        }
    }

    static fromFaceStrings(
        n: number,
        faces: { up: string; down: string; front: string; back: string; left: string; right: string }
    ): NxNCube {
        const ordered: Array<[FaceId, string]> = [
            ['U', faces.up],
            ['D', faces.down],
            ['F', faces.front],
            ['B', faces.back],
            ['L', faces.left],
            ['R', faces.right],
        ];
        const state: FaceId[] = [];
        for (const [f, str] of ordered) {
            if (str.length !== n * n) {
                throw new Error(`Face ${f} has length ${str.length}, expected ${n * n}`);
            }
            for (const ch of str.toLowerCase()) {
                const mapped = COLOR_TO_FACE[ch];
                if (!mapped) {
                    throw new Error(`Invalid sticker color '${ch}' on face ${f}`);
                }
                state.push(mapped);
            }
        }
        return new NxNCube(n, state);
    }

    clone(): NxNCube {
        const copy = new NxNCube(this.n, this.state);
        copy.history.push(...this.history);
        return copy;
    }

    idx(face: FaceId, r: number, c: number): number {
        return FACE_INDEX[face] * this.n * this.n + r * this.n + c;
    }

    get(face: FaceId, r: number, c: number): FaceId {
        return this.state[FACE_INDEX[face] * this.n * this.n + r * this.n + c];
    }

    move(m: string): void {
        const perm = this.perms.get(m);
        if (!perm) {
            throw new Error(`Unknown move '${m}' for ${this.n}x${this.n} cube`);
        }
        const total = this.state.length;
        for (let i = 0; i < total; i++) {
            this.scratch[i] = this.state[perm[i]];
        }
        for (let i = 0; i < total; i++) {
            this.state[i] = this.scratch[i];
        }
        this.history.push(m);
    }

    apply(alg: string | string[]): void {
        const moves = typeof alg === 'string' ? alg.trim().split(/\s+/).filter(Boolean) : alg;
        for (const m of moves) {
            this.move(m);
        }
    }

    isSolved(): boolean {
        const perFace = this.n * this.n;
        for (const f of FACES) {
            const start = FACE_INDEX[f] * perFace;
            const c0 = this.state[start];
            for (let i = 1; i < perFace; i++) {
                if (this.state[start + i] !== c0) return false;
            }
        }
        return true;
    }

    isSolvedInStandardOrientation(): boolean {
        const perFace = this.n * this.n;
        for (const f of FACES) {
            const start = FACE_INDEX[f] * perFace;
            for (let i = 0; i < perFace; i++) {
                if (this.state[start + i] !== f) return false;
            }
        }
        return true;
    }

    centersSolved(): boolean {
        const n = this.n;
        for (const f of FACES) {
            for (let r = 1; r < n - 1; r++) {
                for (let c = 1; c < n - 1; c++) {
                    if (this.get(f, r, c) !== f) return false;
                }
            }
        }
        return true;
    }
}
