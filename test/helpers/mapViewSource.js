import { readdirSync, readFileSync } from 'node:fs';

/*
 * MapView.jsx is being split into hooks and components (from 26 Oct). Each
 * piece carries the line "Moved verbatim out of MapView.jsx". Tests that pin
 * MapView's code read it from wherever it lives now, so moving a block does
 * not break a test whose subject did not change.
 */
const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

export const MAP_VIEW_PATH = 'src/components/MapView.jsx';
const SPLIT_DIRS = ['src/features/map/hooks/', 'src/features/map/components/'];
const SPLIT_MARKER = 'Moved verbatim out of MapView.jsx';

// [{ path, source }] for MapView and every file split out of it.
export function mapViewFiles() {
  const files = [{ path: MAP_VIEW_PATH, source: read(MAP_VIEW_PATH) }];
  for (const dir of SPLIT_DIRS) {
    for (const name of readdirSync(new URL(dir, root)).sort()) {
      if (!/\.jsx?$/.test(name)) continue;
      const source = read(`${dir}${name}`);
      if (source.includes(SPLIT_MARKER)) files.push({ path: `${dir}${name}`, source });
    }
  }
  return files;
}

// MapView and its split-out files as one text, for presence checks.
export function readMapViewSource() {
  return mapViewFiles()
    .map((file) => file.source)
    .join('\n');
}
