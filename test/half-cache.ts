// A server for the files of the Mathlib cache that works only for the first
// files, for the test of a get that fails halfway:
//
//     node test/half-cache.ts <number of files>
//
// It passes the files on, because zan follows no redirect from http.

import * as http from "node:http";

const CACHE = "https://cache.mathlib.org/mathlib4-master";
let left = Number(process.argv[2]);

http
  .createServer(async (request, response) => {
    if (left <= 0) {
      response.writeHead(403).end();
      return;
    }
    left -= 1;
    try {
      const file = await fetch(CACHE + request.url);
      const bytes = Buffer.from(await file.arrayBuffer());
      response.writeHead(file.status, { "content-length": bytes.length }).end(bytes);
    } catch (err) {
      console.error(err);
      response.writeHead(502).end();
    }
  })
  .listen(8123, "127.0.0.1");
