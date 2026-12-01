#!/usr/bin/env node
// `npx zpi …` — thin launcher; the command lives in dist/cli.mjs (built from src/cli.ts).
import { main } from "../dist/cli.mjs";

process.exitCode = await main(process.argv.slice(2));
