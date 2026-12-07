import { readFile, writeFile } from 'node:fs/promises';
import { parseArctave } from './arctave.mjs';
import { render } from './viewer.mjs';

const example = new URL('./examples/action-planner.arctave', import.meta.url);
const source = await readFile(process.argv[2] ?? example, 'utf8');
try {
  const { nodes } = parseArctave(source);
  const output = process.argv[3];
  if (!output) console.log(JSON.stringify({ nodes }, null, 2));
  else if (output.endsWith('.html')) await writeFile(output, render(nodes));
  else if (output.endsWith('.json')) await writeFile(output, JSON.stringify({ nodes }, null, 2) + '\n');
  else throw Error('输出文件须为 .html 或 .json');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
