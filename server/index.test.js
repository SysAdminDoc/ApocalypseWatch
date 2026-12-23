const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const zlib = require("node:zlib");
const { setTimeout: delay } = require("node:timers/promises");

const { startServer } = require("./test-server");

// CVE-2026-111181: padding ends the decoder early, then a later chunk reaches it after it has finished.
// It has to be a route that answers, since the 404 handler unpipes the request.
function getWithTrailingBytes(url) {
  return new Promise((resolve, reject) => {
    const request = http.request(
      url,
      {
        headers: {
          "Content-Type": "application/json",
          "Content-Encoding": "gzip",
          "Transfer-Encoding": "chunked",
        },
      },
      (response) => {
        response.resume();
        resolve(response.statusCode);
      },
    );
    request.once("error", reject);
    request.write(Buffer.concat([zlib.gzipSync('{"a":1}'), Buffer.alloc(8)]));
    delay(300).then(() => request.end("trailing bytes"));
  });
}

describe("malformed requests", () => {
  it("survives a gzip body followed by trailing bytes", async (t) => {
    const { url, child, getOutput } = await startServer(t);
    assert.ok(await getWithTrailingBytes(`${url}/api/health`));

    await delay(500);
    assert.equal(child.exitCode, null, getOutput());
    const second = await fetch(`${url}/api/health`);
    assert.ok(second.status > 0);
  });
});
