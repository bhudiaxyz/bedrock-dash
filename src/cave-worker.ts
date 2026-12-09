/**
 * Cave worker — generates and proves caves off the main thread.
 *
 * Purpose
 *   A generated cave is only shown once the solver bot has finished it, which can take tens of
 *   milliseconds on a desktop and several times that on an old phone. Done on the main thread
 *   when a cave starts, that is a visible freeze; here it runs while the current cave is played.
 *
 * Operations
 *   - Message in: { n, trace? }. Reply: { n, cave, trace? }, the cave caveFor(n) makes (the code is
 *     deterministic, so it is the same cave) and, if asked, the solver's run of it (attract mode).
 *
 * Usage
 *   main.ts prefetch(n): posts n, then primes world/levels.ts with the reply (primeCave).
 *
 * See also: world/levels.ts, world/solver.ts, main.ts; CONTRIBUTING.md "9. Frame loop and idle".
 */
import { caveFor } from "./world/levels";
import { solve } from "./world/solver";

export interface CaveJob {
    n: number;
    trace?: boolean;
}

onmessage = ({ data: { n, trace } }: MessageEvent<CaveJob>) => {
    const cave = caveFor(n);
    postMessage({ n, cave, trace: trace ? solve(cave).trace : undefined });
};
