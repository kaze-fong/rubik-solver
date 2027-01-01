import * as THREE from 'three';
import type { PuzzleType } from '../../types';

export type FaceCode = 'R' | 'L' | 'U' | 'D' | 'F' | 'B' | 'M' | 'E' | 'S' | 'x' | 'y' | 'z';
export type ActiveHand = 'left' | 'right' | 'both';

export interface ParsedMove {
    raw: string;
    face: FaceCode;
    /** World-space unit rotation axis (cubing.js coords: +X=R, +Y=U, +Z=F) */
    axis: THREE.Vector3;
    /** Total signed rotation angle in radians around `axis` */
    angleRad: number;
    /** Which hand(s) execute the turn */
    activeHand: ActiveHand;
    /** Distance from cube center (0..0.5) along the face's outward normal where the hand grips */
    layerDepth: number;
    /** Whether this move is a wide (multi-layer) or inner slice move */
    isWide: boolean;
    /** True for moves on the back/bottom where x-ray silhouette helps visibility */
    isRearMove: boolean;
}

function getPuzzleLayers(puzzleType: PuzzleType): number {
    if (puzzleType === '4x4') return 4;
    if (puzzleType === '5x5') return 5;
    return 3;
}

/**
 * Parses standard 3x3 / 4x4 / 5x5 WCA move notation into 3D rotation & grip parameters.
 * Examples: R, R', R2, Rw, 2Rw', 3Uw2, 2R, r, u', M', x, y2
 */
export function parseCubeMove(moveStr: string, puzzleType: PuzzleType): ParsedMove | null {
    const raw = moveStr.trim();
    if (!raw) return null;

    // Normalize "prime" if any slipped through
    const normalized = raw.replace(/prime/gi, "'");

    // Match: optional leading layer count (e.g. 2, 3), face letter, optional 'w', optional modifier (' or 2 or 2')
    const match = normalized.match(/^(\d+)?([RLUDFBMESxyzrludfb])(w)?(2'|2|')?$/);
    if (!match) return null;

    const leadingNum = match[1] ? parseInt(match[1], 10) : null;
    const rawFace = match[2];
    const hasW = Boolean(match[3]);
    const modifier = match[4] || '';

    const isLowercaseFace = rawFace >= 'a' && rawFace <= 'z' && !['x', 'y', 'z'].includes(rawFace);
    const face = (isLowercaseFace ? rawFace.toUpperCase() : rawFace) as FaceCode;

    const isWide = hasW || isLowercaseFace;
    const isInnerSlice = !isWide && leadingNum !== null && leadingNum >= 2;

    const isPrime = modifier === "'" || modifier === "2'";
    const isDouble = modifier === '2' || modifier === "2'";

    // Base clockwise angle is -PI/2 around the outward face normal (right-hand rule)
    let turns = isDouble ? 2 : 1;
    if (isPrime) turns = -turns;
    const angleRad = -turns * (Math.PI / 2);

    const N = getPuzzleLayers(puzzleType);
    const layerWidth = 1.0 / N;

    // Compute grip depth along the face's outward normal (cube spans -0.5 .. +0.5)
    let layerDepth = 0.5 - layerWidth * 0.5; // outer layer center
    if (face === 'M' || face === 'E' || face === 'S' || face === 'x' || face === 'y' || face === 'z') {
        layerDepth = 0;
    } else if (isWide) {
        const layersCount = Math.min(leadingNum ?? 2, N - 1);
        // Center of the turning block of `layersCount` layers from the outer face
        layerDepth = 0.5 - (layersCount * layerWidth) * 0.5;
    } else if (isInnerSlice && leadingNum !== null) {
        const sliceIndex = Math.min(leadingNum, N);
        layerDepth = 0.5 - (sliceIndex - 0.5) * layerWidth;
    }

    // Outward face normal (axis of clockwise rotation)
    let axis: THREE.Vector3;
    let activeHand: ActiveHand;
    let isRearMove = false;

    switch (face) {
        case 'R':
            axis = new THREE.Vector3(1, 0, 0);
            activeHand = 'right';
            break;
        case 'L':
            axis = new THREE.Vector3(-1, 0, 0);
            activeHand = 'left';
            break;
        case 'U':
            axis = new THREE.Vector3(0, 1, 0);
            activeHand = isPrime ? 'left' : 'right';
            break;
        case 'D':
            axis = new THREE.Vector3(0, -1, 0);
            activeHand = isPrime ? 'right' : 'left';
            isRearMove = true;
            break;
        case 'F':
            axis = new THREE.Vector3(0, 0, 1);
            activeHand = isPrime ? 'left' : 'right';
            break;
        case 'B':
            axis = new THREE.Vector3(0, 0, -1);
            activeHand = isPrime ? 'left' : 'right';
            isRearMove = true;
            break;
        case 'M':
            axis = new THREE.Vector3(-1, 0, 0);
            activeHand = 'left';
            isRearMove = true;
            break;
        case 'E':
            axis = new THREE.Vector3(0, -1, 0);
            activeHand = 'left';
            break;
        case 'S':
            axis = new THREE.Vector3(0, 0, 1);
            activeHand = 'right';
            break;
        case 'x':
            axis = new THREE.Vector3(1, 0, 0);
            activeHand = 'both';
            break;
        case 'y':
            axis = new THREE.Vector3(0, 1, 0);
            activeHand = 'both';
            break;
        case 'z':
            axis = new THREE.Vector3(0, 0, 1);
            activeHand = 'both';
            break;
    }

    return {
        raw,
        face,
        axis,
        angleRad,
        activeHand,
        layerDepth,
        isWide: isWide || isInnerSlice,
        isRearMove,
    };
}
