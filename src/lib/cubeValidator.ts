import type { PuzzleType, ScanningState } from '../types';

export interface CubeValidationResult {
    invalidStickers: Set<string>; // format: `${face}:${index}`
    issues: string[];
}

const OPPOSITE_PAIRS = new Set(['ro', 'or', 'yw', 'wy', 'bg', 'gb']);
const COLOR_NAMES: Record<string, string> = {
    r: 'Red',
    o: 'Orange',
    y: 'Yellow',
    w: 'White',
    b: 'Blue',
    g: 'Green',
};

// Standard valid physical corners (sorted color triples) for standard Western scheme
// Front=r, Right=g, Up=y, Down=w, Left=b, Back=o
const VALID_CORNERS = new Set([
    'gry', // FUR
    'bry', // FUL
    'grw', // FDR
    'brw', // FDL
    'goy', // BUR
    'boy', // BUL
    'gow', // BDR
    'bow', // BDL
]);

const VALID_EDGES = new Set([
    'ry', 'gr', 'rw', 'br',
    'oy', 'go', 'ow', 'bo',
    'gy', 'by', 'gw', 'bw',
]);

function normalizeColor(c: string | undefined): string {
    if (!c || c === '?') return '';
    const l = c.toLowerCase();
    if (l === 'f') return 'r';
    if (l === 'u') return 'y';
    if (l === 'd') return 'w';
    if (l === 'l') return 'b';
    return COLOR_NAMES[l] ? l : '';
}

export function rotateFaceStringCW(faceStr: string, size: number): string {
    if (faceStr.length !== size * size) return faceStr;
    const out = new Array<string>(size * size);
    for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
            out[r * size + c] = faceStr[(size - 1 - c) * size + r];
        }
    }
    return out.join('');
}

export function validateCubeFaces(
    faces: Record<keyof ScanningState, string[]>,
    puzzleType: PuzzleType
): CubeValidationResult {
    const invalidStickers = new Set<string>();
    const issues: string[] = [];

    const size = puzzleType === '3x3' ? 3 : puzzleType === '4x4' ? 4 : 5;
    const tl = 0;
    const tr = size - 1;
    const bl = (size - 1) * size;
    const br = size * size - 1;

    const get = (f: keyof ScanningState, i: number) => normalizeColor(faces[f]?.[i]);

    // 1. Validate all 8 corners
    const cornerDefs: Array<{ name: string; slots: Array<{ f: keyof ScanningState; i: number }> }> = [
        { name: 'Front-Up-Right', slots: [{ f: 'front', i: tr }, { f: 'up', i: br }, { f: 'right', i: tl }] },
        { name: 'Front-Up-Left', slots: [{ f: 'front', i: tl }, { f: 'up', i: bl }, { f: 'left', i: tr }] },
        { name: 'Front-Down-Right', slots: [{ f: 'front', i: br }, { f: 'down', i: tr }, { f: 'right', i: bl }] },
        { name: 'Front-Down-Left', slots: [{ f: 'front', i: bl }, { f: 'down', i: tl }, { f: 'left', i: br }] },
        { name: 'Back-Up-Right', slots: [{ f: 'back', i: tl }, { f: 'up', i: tr }, { f: 'right', i: tr }] },
        { name: 'Back-Up-Left', slots: [{ f: 'back', i: tr }, { f: 'up', i: tl }, { f: 'left', i: tl }] },
        { name: 'Back-Down-Right', slots: [{ f: 'back', i: bl }, { f: 'down', i: br }, { f: 'right', i: br }] },
        { name: 'Back-Down-Left', slots: [{ f: 'back', i: br }, { f: 'down', i: bl }, { f: 'left', i: bl }] },
    ];

    const seenCorners = new Map<string, { name: string; slots: Array<{ f: keyof ScanningState; i: number }> }>();
    let validCornerCount = 0;
    let cornerTwistSum = 0;

    for (const corner of cornerDefs) {
        const colors = corner.slots.map(s => get(s.f, s.i));
        if (colors.some(c => !c)) continue; // skip incomplete corners

        // Duplicate color on same corner
        const unique = new Set(colors);
        if (unique.size < 3) {
            const dup = colors.find((c, idx) => colors.indexOf(c) !== idx)!;
            issues.push(`Corner ${corner.name} has duplicate ${COLOR_NAMES[dup]}`);
            corner.slots.forEach(s => invalidStickers.add(`${s.f}:${s.i}`));
            continue;
        }

        // Opposite colors on same corner
        let hasOpposite = false;
        for (let a = 0; a < 3; a++) {
            for (let b = a + 1; b < 3; b++) {
                if (OPPOSITE_PAIRS.has(colors[a] + colors[b])) {
                    issues.push(`Corner ${corner.name} has opposite colors (${COLOR_NAMES[colors[a]]} + ${COLOR_NAMES[colors[b]]})`);
                    corner.slots.forEach(s => invalidStickers.add(`${s.f}:${s.i}`));
                    hasOpposite = true;
                    break;
                }
            }
            if (hasOpposite) break;
        }
        if (hasOpposite) continue;

        const key = [...colors].sort().join('');
        if (!VALID_CORNERS.has(key)) {
            issues.push(`Corner ${corner.name} has invalid color combo`);
            corner.slots.forEach(s => invalidStickers.add(`${s.f}:${s.i}`));
        } else if (seenCorners.has(key)) {
            const prev = seenCorners.get(key)!;
            const combo = [...colors].sort().map(c => COLOR_NAMES[c]).join('/');
            issues.push(`Duplicate corner (${combo}) at ${prev.name} & ${corner.name}`);
            corner.slots.forEach(s => invalidStickers.add(`${s.f}:${s.i}`));
            prev.slots.forEach(s => invalidStickers.add(`${s.f}:${s.i}`));
        } else {
            seenCorners.set(key, corner);
            validCornerCount++;
            // Check corner twist (U/D sticker orientation relative to U/D slot = slot index 1)
            // Standard cyclic CW order of slots for each corner:
            // Even corners (FUR, FDL, BUL, BDR) vs odd corners (FUL, FDR, BUR, BDL)
            const udIdx = colors.findIndex(c => c === 'y' || c === 'w');
            if (udIdx !== -1) {
                // slot[1] is always Up or Down.
                // For FUR, FDL, BUL, BDR: [F/B, U/D, R/L] -> ud at 1 => 0; ud at 2 => 1; ud at 0 => 2
                // For FUL, FDR, BUR, BDL: [F/B, U/D, R/L] -> ud at 1 => 0; ud at 0 => 1; ud at 2 => 2
                const isEvenCorner = corner.name === 'Front-Up-Right' || corner.name === 'Front-Down-Left' || corner.name === 'Back-Up-Left' || corner.name === 'Back-Down-Right';
                if (udIdx === 1) cornerTwistSum += 0;
                else if (udIdx === 2) cornerTwistSum += isEvenCorner ? 1 : 2;
                else cornerTwistSum += isEvenCorner ? 2 : 1;
            }
        }
    }

    if (validCornerCount === 8 && cornerTwistSum % 3 !== 0) {
        issues.push('Impossible corner twist (1 corner is twisted — check corner stickers)');
    }

    // 2. Validate middle edges for odd cubes (3x3 and 5x5)
    if (size === 3 || size === 5) {
        const mid = Math.floor(size / 2);
        const topMid = mid;
        const leftMid = mid * size;
        const rightMid = mid * size + (size - 1);
        const botMid = (size - 1) * size + mid;

        const edgeDefs: Array<{ name: string; slots: [{ f: keyof ScanningState; i: number }, { f: keyof ScanningState; i: number }] }> = [
            { name: 'Front-Up', slots: [{ f: 'front', i: topMid }, { f: 'up', i: botMid }] },
            { name: 'Front-Right', slots: [{ f: 'front', i: rightMid }, { f: 'right', i: leftMid }] },
            { name: 'Front-Down', slots: [{ f: 'front', i: botMid }, { f: 'down', i: topMid }] },
            { name: 'Front-Left', slots: [{ f: 'front', i: leftMid }, { f: 'left', i: rightMid }] },
            { name: 'Back-Up', slots: [{ f: 'back', i: topMid }, { f: 'up', i: topMid }] },
            { name: 'Back-Right', slots: [{ f: 'back', i: leftMid }, { f: 'right', i: rightMid }] },
            { name: 'Back-Down', slots: [{ f: 'back', i: botMid }, { f: 'down', i: botMid }] },
            { name: 'Back-Left', slots: [{ f: 'back', i: rightMid }, { f: 'left', i: leftMid }] },
            { name: 'Up-Right', slots: [{ f: 'up', i: rightMid }, { f: 'right', i: topMid }] },
            { name: 'Up-Left', slots: [{ f: 'up', i: leftMid }, { f: 'left', i: topMid }] },
            { name: 'Down-Right', slots: [{ f: 'down', i: rightMid }, { f: 'right', i: botMid }] },
            { name: 'Down-Left', slots: [{ f: 'down', i: leftMid }, { f: 'left', i: botMid }] },
        ];

        const seenEdges = new Map<string, typeof edgeDefs[number]>();

        for (const edge of edgeDefs) {
            const c1 = get(edge.slots[0].f, edge.slots[0].i);
            const c2 = get(edge.slots[1].f, edge.slots[1].i);
            if (!c1 || !c2) continue;

            if (c1 === c2) {
                issues.push(`Edge ${edge.name} has duplicate ${COLOR_NAMES[c1]}`);
                edge.slots.forEach(s => invalidStickers.add(`${s.f}:${s.i}`));
                continue;
            }
            if (OPPOSITE_PAIRS.has(c1 + c2)) {
                issues.push(`Edge ${edge.name} has opposite colors (${COLOR_NAMES[c1]} + ${COLOR_NAMES[c2]})`);
                edge.slots.forEach(s => invalidStickers.add(`${s.f}:${s.i}`));
                continue;
            }
            const key = [c1, c2].sort().join('');
            if (!VALID_EDGES.has(key)) {
                issues.push(`Edge ${edge.name} has invalid colors`);
                edge.slots.forEach(s => invalidStickers.add(`${s.f}:${s.i}`));
            } else if (seenEdges.has(key)) {
                const prev = seenEdges.get(key)!;
                const combo = [c1, c2].sort().map(c => COLOR_NAMES[c]).join('/');
                issues.push(`Duplicate edge (${combo}) at ${prev.name} & ${edge.name}`);
                edge.slots.forEach(s => invalidStickers.add(`${s.f}:${s.i}`));
                prev.slots.forEach(s => invalidStickers.add(`${s.f}:${s.i}`));
            } else {
                seenEdges.set(key, edge);
            }
        }
    }

    // 3. Validate all 24 wing-edge pieces on 4x4 and 5x5 (exact SO(3)-invariant chirality)
    if (size === 4 || size === 5) {
        const s = size;
        const m1 = 1;
        const m2 = s - 2;
        const e = s - 1;
        const at = (r: number, c: number) => r * s + c;

        const wingDefs: Array<{ name: string; slots: [{ f: keyof ScanningState; i: number }, { f: keyof ScanningState; i: number }] }> = [
            { name: 'Front-Up (L)', slots: [{ f: 'front', i: at(0, m1) }, { f: 'up', i: at(e, m1) }] },
            { name: 'Front-Up (R)', slots: [{ f: 'up', i: at(e, m2) }, { f: 'front', i: at(0, m2) }] },
            { name: 'Front-Left (U)', slots: [{ f: 'left', i: at(m1, e) }, { f: 'front', i: at(m1, 0) }] },
            { name: 'Front-Right (U)', slots: [{ f: 'front', i: at(m1, e) }, { f: 'right', i: at(m1, 0) }] },
            { name: 'Front-Left (D)', slots: [{ f: 'front', i: at(m2, 0) }, { f: 'left', i: at(m2, e) }] },
            { name: 'Front-Right (D)', slots: [{ f: 'right', i: at(m2, 0) }, { f: 'front', i: at(m2, e) }] },
            { name: 'Front-Down (L)', slots: [{ f: 'down', i: at(0, m1) }, { f: 'front', i: at(e, m1) }] },
            { name: 'Front-Down (R)', slots: [{ f: 'front', i: at(e, m2) }, { f: 'down', i: at(0, m2) }] },
            { name: 'Back-Up (R)', slots: [{ f: 'back', i: at(0, m1) }, { f: 'up', i: at(0, m2) }] },
            { name: 'Back-Up (L)', slots: [{ f: 'up', i: at(0, m1) }, { f: 'back', i: at(0, m2) }] },
            { name: 'Back-Right (U)', slots: [{ f: 'right', i: at(m1, e) }, { f: 'back', i: at(m1, 0) }] },
            { name: 'Back-Left (U)', slots: [{ f: 'back', i: at(m1, e) }, { f: 'left', i: at(m1, 0) }] },
            { name: 'Back-Right (D)', slots: [{ f: 'back', i: at(m2, 0) }, { f: 'right', i: at(m2, e) }] },
            { name: 'Back-Left (D)', slots: [{ f: 'left', i: at(m2, 0) }, { f: 'back', i: at(m2, e) }] },
            { name: 'Back-Down (R)', slots: [{ f: 'down', i: at(e, m2) }, { f: 'back', i: at(e, m1) }] },
            { name: 'Back-Down (L)', slots: [{ f: 'back', i: at(e, m2) }, { f: 'down', i: at(e, m1) }] },
            { name: 'Up-Right (F)', slots: [{ f: 'right', i: at(0, m1) }, { f: 'up', i: at(m2, e) }] },
            { name: 'Up-Right (B)', slots: [{ f: 'up', i: at(m1, e) }, { f: 'right', i: at(0, m2) }] },
            { name: 'Down-Right (F)', slots: [{ f: 'down', i: at(m1, e) }, { f: 'right', i: at(e, m1) }] },
            { name: 'Down-Right (B)', slots: [{ f: 'right', i: at(e, m2) }, { f: 'down', i: at(m2, e) }] },
            { name: 'Up-Left (B)', slots: [{ f: 'left', i: at(0, m1) }, { f: 'up', i: at(m1, 0) }] },
            { name: 'Up-Left (F)', slots: [{ f: 'up', i: at(m2, 0) }, { f: 'left', i: at(0, m2) }] },
            { name: 'Down-Left (B)', slots: [{ f: 'down', i: at(m2, 0) }, { f: 'left', i: at(e, m1) }] },
            { name: 'Down-Left (F)', slots: [{ f: 'left', i: at(e, m2) }, { f: 'down', i: at(m1, 0) }] },
        ];

        const seenWings = new Map<string, typeof wingDefs[number]>();

        for (const wing of wingDefs) {
            const c1 = get(wing.slots[0].f, wing.slots[0].i);
            const c2 = get(wing.slots[1].f, wing.slots[1].i);
            if (!c1 || !c2) continue;

            if (c1 === c2) {
                issues.push(`Wing ${wing.name} has duplicate ${COLOR_NAMES[c1]}`);
                wing.slots.forEach(sl => invalidStickers.add(`${sl.f}:${sl.i}`));
                continue;
            }
            if (OPPOSITE_PAIRS.has(c1 + c2)) {
                issues.push(`Wing ${wing.name} has opposite colors (${COLOR_NAMES[c1]} + ${COLOR_NAMES[c2]})`);
                wing.slots.forEach(sl => invalidStickers.add(`${sl.f}:${sl.i}`));
                continue;
            }
            const orientedKey = c1 + c2;
            if (seenWings.has(orientedKey)) {
                const prev = seenWings.get(orientedKey)!;
                issues.push(`Duplicate wing (${COLOR_NAMES[c1]}/${COLOR_NAMES[c2]}) at ${prev.name} & ${wing.name}`);
                wing.slots.forEach(sl => invalidStickers.add(`${sl.f}:${sl.i}`));
                prev.slots.forEach(sl => invalidStickers.add(`${sl.f}:${sl.i}`));
            } else {
                seenWings.set(orientedKey, wing);
            }
        }
    }

    // 4. Validate 4x4 / 5x5 independent piece-orbit color counts when all 6 faces are filled
    const faceKeys: (keyof ScanningState)[] = ['front', 'right', 'up', 'down', 'left', 'back'];
    const allComplete = faceKeys.every(f => faces[f].length === size * size && faces[f].every(s => !!normalizeColor(s)));

    if (allComplete && size === 5) {
        checkOrbitCounts(faces, faceKeys, [6, 8, 16, 18], 4, 'X-centers (inner diagonals)', issues);
        checkOrbitCounts(faces, faceKeys, [7, 11, 13, 17], 4, '+-centers (inner cross)', issues);
        checkOrbitCounts(faces, faceKeys, [1, 3, 5, 9, 15, 19, 21, 23], 8, 'Wing edges', issues);
    } else if (allComplete && size === 4) {
        checkOrbitCounts(faces, faceKeys, [5, 6, 9, 10], 4, 'Inner centers', issues);
        checkOrbitCounts(faces, faceKeys, [1, 2, 4, 7, 8, 11, 13, 14], 8, 'Wing edges', issues);
    }

    return { invalidStickers, issues };
}

function checkOrbitCounts(
    faces: Record<keyof ScanningState, string[]>,
    faceKeys: (keyof ScanningState)[],
    indices: number[],
    expectedPerColor: number,
    orbitName: string,
    issues: string[]
) {
    const counts: Record<string, number> = { r: 0, o: 0, y: 0, w: 0, b: 0, g: 0 };
    for (const f of faceKeys) {
        for (const idx of indices) {
            const c = normalizeColor(faces[f][idx]);
            if (c && counts[c] !== undefined) counts[c]++;
        }
    }
    const bad = Object.entries(counts)
        .filter(([_, count]) => count !== expectedPerColor)
        .map(([c, count]) => `${COLOR_NAMES[c]}:${count}`);
    if (bad.length > 0) {
        issues.push(`${orbitName} need ${expectedPerColor}/color (${bad.join(', ')})`);
    }
}
