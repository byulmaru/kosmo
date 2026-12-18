import { readFile } from 'node:fs/promises';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const mappedSourcePrefixes = ['/apps/', '/packages/', '/node_modules/', '\0'];

const virtualSourceNames = new Set(['__prelude__', '__debugid__', '__sentryReleaseConstants__']);

const flatMaps = (sourceMap) =>
  Array.isArray(sourceMap.sections)
    ? sourceMap.sections.map((section) => section.map ?? {})
    : [sourceMap];

export function sourceMapErrors(sourceMap) {
  const maps = flatMaps(sourceMap);
  const errors = [];
  if (
    maps.length === 0 ||
    !maps.every((map) => Array.isArray(map.sourcesContent) && map.sourcesContent.length > 0)
  ) {
    errors.push('missing sourcesContent');
  }
  const unmapped = maps
    .flatMap((map) => map.sources ?? [])
    .filter(
      (source) =>
        !(
          typeof source === 'string' &&
          (mappedSourcePrefixes.some((prefix) => source.startsWith(prefix)) ||
            virtualSourceNames.has(source))
        ),
    );
  if (unmapped.length > 0) {
    errors.push(
      `sources outside ${[...mappedSourcePrefixes, ...virtualSourceNames].map((prefix) => JSON.stringify(prefix)).join(', ')}: ${unmapped
        .slice(0, 5)
        .map((source) => JSON.stringify(source))
        .join(', ')}`,
    );
  }
  return errors;
}

export async function checkSourceMapFiles(files) {
  const errors = [];
  for (const file of files) {
    for (const error of sourceMapErrors(JSON.parse(await readFile(file, 'utf8')))) {
      errors.push(`${file}: ${error}`);
    }
  }
  return errors;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const errors = await checkSourceMapFiles(process.argv.slice(2));
  if (errors.length > 0) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
}
