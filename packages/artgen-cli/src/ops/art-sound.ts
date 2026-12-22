/**
 * `soundgen` (docs/SOUNDGEN.md C.2): sounds and tunes from a JSON file to WAV files, pictures and checks. It sits in the art module
 * because that is the full CLI; it needs no project. The work is in `../soundgen.ts`.
 */
import { join } from 'node:path';
import { exportSounds } from '../soundgen.ts';
import { defineOp, p } from './registry.ts';

export const soundgen = defineOp({
  name: 'soundgen', module: 'art', effect: 'render',
  summary: 'Render a file of sound effects and tunes to WAV files to listen to, with a frequency picture and the automatic checks of each.',
  params: {
    file: p.str('the JSON file: { "style": …, "sounds": { "<id>": … }, "tunes": { "<id>": … } }', { positional: true, required: 'soundgen: <spec.json>' }),
    out: p.str('the folder to write to: <id>.<variant>.wav, <id>.<layer>.wav, <id>.mix.wav, <id>.png and report.json', { required: 'soundgen: --out <dir>' }),
  },
  run: (i: { file: string; out: string }) => ({ out: i.out, ...exportSounds(i.file, i.out) }),
  cli: {
    usage: '       artgen soundgen <spec.json> --out <dir>         sounds and tunes as WAV files, pictures and checks; exit 1 when a check fails',
    text: r => [
      ...r.entries.flatMap(e => [
        `${e.id} (${e.what}, ${e.seconds} s): ${e.files.length - 1} WAV file${e.files.length === 2 ? '' : 's'}, ${e.id}.png`,
        ...e.checks.map(c => `  ${c.status === 'fail' ? 'FAIL' : c.status.padEnd(4)} ${c.id.padEnd(9)} ${c.detail}`),
      ]),
      `${r.entries.length} ${r.entries.length === 1 ? 'entry' : 'entries'}, ${r.ok ? 'no check failed' : `failed: ${r.entries.filter(e => e.checks.some(c => c.status === 'fail')).map(e => e.id).join(', ')}`}; ${join(r.out, 'report.json')}`,
    ].join('\n'),
    exit: r => (r.ok ? 0 : 1),
  },
  mcp: { exclude: 'reads and writes files by path outside the art/ sandbox, and its WAV files are for a person to hear' }, python: {},
});
