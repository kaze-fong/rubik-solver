declare module 'cubejs' {
    class Cube {
        static initSolver(): void;
        static fromString(str: string): Cube;
        static random(): Cube;
        solve(): string;
    }
    export default Cube;
}
