const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// Starts the real server in a child process on a throwaway data folder. A blank value beats a .env entry,
// so a developer's own notification settings never reach a test run.
const ISOLATED_ENV = {
  HOST: "127.0.0.1",
  PORT: "0",
  LOG_LEVEL: "info",
  TELEGRAM_BOT_TOKEN: "",
  TELEGRAM_CHAT_ID: "",
  DISCORD_WEBHOOK_URL: "",
  NTFY_TOPIC: "",
  CORS_ORIGINS: "",
};

function makeDataDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "aw-server-"));
}

function removeDataDir(dataDir) {
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

function startServer(t, { env = {}, dataDir = makeDataDir() } = {}) {
  const child = spawn(process.execPath, [path.join(__dirname, "index.js")], {
    env: { ...process.env, ...ISOLATED_ENV, EWS_DATA_DIR: dataDir, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const exited = new Promise((resolve) => child.once("exit", (code) => resolve(code)));
  let output = "";

  t.after(async () => {
    child.kill();
    await exited;
    removeDataDir(dataDir);
  });

  return new Promise((resolve, reject) => {
    const collect = (chunk) => {
      output += chunk;
      const match = output.match(/listening on http:\/\/localhost:(\d+)/);
      if (match) {
        const port = Number(match[1]);
        resolve({ url: `http://127.0.0.1:${port}`, port, child, exited, dataDir, getOutput: () => output });
      }
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    exited.then((code) => reject(new Error(`Server exited with code ${code} before listening:\n${output}`)));
  });
}

module.exports = { makeDataDir, removeDataDir, startServer };
