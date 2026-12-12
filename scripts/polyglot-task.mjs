#!/usr/bin/env node
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";

const ROOT_DIR = resolve(import.meta.dirname, "..");
const MOBILE_DIR = join(ROOT_DIR, "apps", "mobile");

const [, , domain, subcommand, ...rawExtraArgs] = process.argv;
const extraArgs =
  rawExtraArgs[0] === "--" ? rawExtraArgs.slice(1) : rawExtraArgs;

function runProcess(cmd, args, cwd, label) {
  const child = spawn(cmd, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  child.on("error", (err) => {
    if (err && err.code === "ENOENT") {
      console.error(
        `[polyglot-task] '${cmd}' was not found in PATH while running '${label}'.`
      );
      process.exit(127);
    }
    console.error(`[polyglot-task] Failed to run '${label}':`, err);
    process.exit(1);
  });

  child.on("exit", (code, signal) => {
    if (signal) {
      process.exit(1);
    }
    process.exit(code ?? 0);
  });
}

if (domain === "mobile") {
  if (!subcommand) {
    console.error("Missing flutter subcommand for mobile.");
    process.exit(1);
  }
  runProcess(
    "flutter",
    [subcommand, ...extraArgs],
    MOBILE_DIR,
    `mobile:${subcommand}`
  );
} else {
  console.error(
    "Usage: node scripts/polyglot-task.mjs mobile <subcommand> [args...]"
  );
  process.exit(1);
}
