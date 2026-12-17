import { readFile } from 'node:fs/promises';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

// Sentry Code Mappings for Web and Native expect workspace-root-relative sources; `\0` marks Metro virtual modules.
const mappedSourcePrefixes = ['/apps/', '/packages/', '/node_modules/', '\0'];

// Metro and the Sentry plugin emit these synthetic sources without any path; matching exact names keeps machine paths rejected.
const virtualSourceNames = new Set(['__prelude__', '__debugid__', '__sentryReleaseConstants__']);

// Since Expo SDK 58 the web export writes indexed maps (`sections`), which keep
// sources and sourcesContent inside each section instead of at the top level.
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
