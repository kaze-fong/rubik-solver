import solver from 'rubiks-cube-solver';
import { solveBigCube, type FaceStateInput } from './bigCube/reductionSolver';

export async function solve4x4Cube(stateObj: FaceStateInput): Promise<string> {
    return solveBigCube(4, stateObj);
}

export async function solve5x5Cube(stateObj: FaceStateInput): Promise<string> {
    return solveBigCube(5, stateObj);
}

/**
 * Normalizes the state string by mapping color initials to face notations.
 * Red (r) -> Front (f)
 * White (w) -> Down (d)
 * Yellow (y) -> Up (u)
 * Blue (b) -> Left (l)
 * Green (g) -> Right (r)
 * Orange (o) -> Back (b)
 */
function normalizeState(state: string): string {
    const mapping: Record<string, string> = {
        'r': 'f', // Red -> Front
        'w': 'd', // White -> Down
        'y': 'u', // Yellow -> Up
        'b': 'l', // Blue -> Left
        'g': 'r', // Green -> Right
        'o': 'b', // Orange -> Back
        'f': 'f',
        'u': 'u',
        'd': 'd',
        'l': 'l'
    };

    const cleanState = state.replace(/\s+/g, '').toLowerCase();
    return cleanState.split('').map(char => mapping[char] || char).join('');
}

/**
 * Solves a Rubik's Cube given its state string.
 * State string order: front, right, up, down, left, back (9 characters each, total 54).
 * Characters: f, r, u, d, l, b (representing the center color of that face).
 * 
 * @param state The 54-character state string.
 * @returns The solve moves.
 */
export function solveCube(state: string) {
    try {
        if (!state) {
            throw new Error("State string is required.");
        }

        const normalized = normalizeState(state);

        if (normalized.length !== 54) {
            throw new Error(`Invalid state length: expected 54 characters (excluding spaces), got ${normalized.length}`);
        }

        const validChars = /^[frudlb]+$/;
        if (!validChars.test(normalized)) {
            throw new Error("Invalid characters in state string. Must be f, r, u, d, l, b (or g, r, w, y, o, b).");
        }

        const options = { partitioned: true };
        const result = (solver as any)(normalized, options);
        return result;
    } catch (error) {
        console.error("Solver error:", error);
        throw new Error("Failed to solve the cube. Ensure the state is valid.");
    }
}

/**
 * Normalizes the solver output to a more readable format for the AI.
 */
export function formatSolution(solution: any): string {
    if (typeof solution === 'string') return solution;

    const parts = [];

    const cross = solution.cross?.filter((m: string) => m.trim() !== '') || [];
    const f2l = solution.f2l?.filter((m: string) => m.trim() !== '') || [];
    const oll = solution.oll?.trim() || '';
    const pll = solution.pll?.trim() || '';

    if (cross.length > 0) parts.push(`Cross: ${cross.join(', ')}`);
    if (f2l.length > 0) parts.push(`F2L: ${f2l.join(', ')}`);
    if (oll) parts.push(`OLL: ${oll}`);
    if (pll) parts.push(`PLL: ${pll}`);

    return parts.length > 0 ? parts.join('\n') : "The cube is already solved!";
}

/**
 * Formats the solver output precisely to the standard WCA alg notation for twisty-player.
 * Removes 'prime' and outputs a single space-separated string.
 */
export function formatSolutionForTwisty(solution: any): string {
    if (typeof solution === 'string') return solution.replace(/prime/gi, "'");

    const parts = [];
    const cross = solution.cross?.filter((m: string) => m.trim() !== '') || [];
    const f2l = solution.f2l?.filter((m: string) => m.trim() !== '') || [];
    const oll = solution.oll?.trim() || '';
    const pll = solution.pll?.trim() || '';

    if (cross.length > 0) parts.push(cross.join(' '));
    if (f2l.length > 0) parts.push(f2l.join(' '));
    if (oll) parts.push(oll);
    if (pll) parts.push(pll);

    const alg = parts.join(' ');
    return alg.replace(/prime/gi, "'").replace(/\s+/g, ' ').trim();
}

/**
 * Inverts an algorithm string to generate the scramble from the solution.
 */
export function invertAlg(alg: string): string {
    if (!alg) return '';
    return alg.split(' ').reverse().map(move => {
        if (!move) return '';
        if (move.endsWith("'")) return move.slice(0, -1);
        if (move.endsWith("2")) return move;
        return move + "'";
    }).filter(m => m !== '').join(' ');
}
