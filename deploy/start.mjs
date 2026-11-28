/**
 * Container entrypoint (PID 1). Publishes this build's static files, then runs the backend and the Next server side
 * by side. SIGTERM (Swarm stopping this container once the new one is healthy) goes to both: the backend finishes
 * its running step and releases the keeper lease, Next finishes open requests. If either one dies on its own, the
 * other is stopped too, so the container exits and Swarm replaces it.
 */
import { spawn } from "node:child_process";

await import("./publish-static.mjs");

const backend = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "--import", "tsx", "src/index.ts"], {
  cwd: "backend",
  stdio: ["inherit", "inherit", "inherit", "ipc"],
  // the backend listens inside the container only, on 4000 (web/next.config.ts forwards to it)
  env: { ...process.env, PORT: "4000" },
});
const web = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", process.env.PORT ?? "3000"], {
  cwd: "web",
  stdio: "inherit",
  env: process.env,
});
const children = [backend, web];

let stopping = false;
let exitCode = 0;
const stop = (signal) => {
  if (stopping) return;
  stopping = true;
  // the backend gets the hand-over over IPC too, so it works the same where signals can't be caught (Windows)
  if (backend.connected) backend.send("shutdown");
  else if (backend.exitCode === null) backend.kill(signal);
  if (web.exitCode === null) web.kill(signal);
  // Swarm sends SIGKILL after its stop grace period anyway (set it to 30 s); don't outlive it
  setTimeout(() => process.exit(exitCode || 1), 28_000).unref();
};
process.on("SIGTERM", () => stop("SIGTERM"));
process.on("SIGINT", () => stop("SIGINT"));

let alive = children.length;
for (const c of children)
  c.on("exit", (code) => {
    alive--;
    if (!stopping) {
      console.error(`[start] ${c === backend ? "backend" : "web"} exited (${code}); stopping the container`);
      exitCode = code || 1;
      stop("SIGTERM");
    }
    if (alive === 0) process.exit(exitCode);
  });
