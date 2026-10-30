import { readdirSync, readFileSync } from 'node:fs';

/*
 * A source file and the files split out of it (LanternDetailsDrawer.jsx and
 * StatisticsPage.jsx, 30 Oct 2026). Each split-out file carries the line
 * "Moved verbatim out of <name>.", so a test that pins code finds it wherever
 * it lives now, as tests/helpers/mapViewSource.js does for MapView.
 */
const root = new URL('../../', import.meta.url);

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const url = new URL(entry.isDirectory() ? `${entry.name}/` : entry.name, dir);
    if (entry.isDirectory()) return sourceFiles(url);
    return /\.jsx?$/.test(entry.name) ? [url] : [];
  });
}

// The file and its split-out files as one text, for presence checks.
export function readSplitSource(path) {
  const marker = `Moved verbatim out of ${path.split('/').pop()}.`;
  const parts = [readFileSync(new URL(path, root), 'utf8')];
  for (const file of sourceFiles(new URL('src/', root))) {
    const text = readFileSync(file, 'utf8');
    if (text.includes(marker)) parts.push(text);
  }
  return parts.join('\n');
}
