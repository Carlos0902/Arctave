import { readFile } from 'node:fs/promises';
import { createServicesForGrammar } from 'langium/grammar';
import { compileDocument } from './model.mjs';

const grammar = await readFile(new URL('./architecture.langium', import.meta.url), 'utf8');
const services = await createServicesForGrammar({ grammar });

export function parseArctave(source) {
  const result = services.parser.LangiumParser.parse(source);
  const errors = [...result.lexerErrors, ...result.parserErrors];
  if (errors.length) throw Error(errors.map(error => error.message).join('\n'));
  const { nodes, flows } = result.value;
  return { components: nodes, flows, nodes: compileDocument(nodes, flows) };
}
