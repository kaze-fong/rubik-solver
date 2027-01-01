declare module 'rubiks-cube-solver' {
    interface SolverOptions {
        partitioned?: boolean;
    }

    interface PartitionedSolution {
        cross: string[];
        f2l: string[];
        oll: string;
        pll: string;
    }

    function solver(state: string, options?: SolverOptions): string | PartitionedSolution;

    export default solver;
}
