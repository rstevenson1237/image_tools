#!/usr/bin/env node
/** `artgen-maps.js`: the map and dungeon engines alone (`map`, `dungeon`, `formats`), with no pixel-art pipeline. */
import { mapsMain } from './maps-cli.ts';

// exit only once stdout and stderr are flushed: process.exit() drops what a pipe has not taken yet (a `--json` answer
// over 64 KiB came out cut in `artgen brief list --json | …`, #80)
const exit = (code: number) => process.stdout.write('', () => process.stderr.write('', () => process.exit(code)));
mapsMain(process.argv.slice(2)).then(exit, e => { console.error(e instanceof Error ? e.message : e); exit(1); });
