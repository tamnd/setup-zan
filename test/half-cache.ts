// A server for the files of the Mathlib cache that works only for the first
// files, for the test of a get that fails halfway:
//
//     node test/half-cache.ts <number of files>

import * as http from "node:http";

const CACHE = "https://cache.mathlib.org/mathlib4-master";
let left = Number(process.argv[2]);

http
  .createServer((request, response) => {
    if (left > 0) {
      left -= 1;
      response.writeHead(302, { location: CACHE + request.url });
    } else {
      response.writeHead(403);
    }
    response.end();
  })
  .listen(8123, "127.0.0.1");
