// Print where the action puts the cache of a project, and the key that a job
// saves it with, for the tests that look at a cache or change one:
//
//     node test/key.ts <directory> <suffix> <job>

import * as path from "node:path";
import { cacheKeys, readToolchain, stageDir } from "../src/project.ts";

const [dir, suffix, job] = process.argv.slice(2);
const project = path.resolve(process.env.GITHUB_WORKSPACE ?? ".", dir);
console.log(`stage=${stageDir(project)}`);
console.log(`key=${cacheKeys(project, readToolchain(project) ?? "", suffix, undefined, job).key}`);
