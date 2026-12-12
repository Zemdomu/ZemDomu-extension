import * as path from 'path';
import * as fs from 'fs/promises';
import type { SemanticPageConfiguration } from 'zemdomu';

/** Page ownership is explicit. An arbitrary reusable component is not a page. */
export function configuredPages(value: unknown, rootDir: string): { pages: SemanticPageConfiguration[]; errors: string[] } {
  const pages: SemanticPageConfiguration[] = [];
  const errors: string[] = [];
  if (!Array.isArray(value)) return { pages, errors: ['zemdomu.pages must be an array.'] };
  const routes = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== 'object' || typeof item.route !== 'string'
      || !item.route.startsWith('/') || typeof item.entryFile !== 'string' || !item.entryFile.trim()) {
      errors.push('Each zemdomu.pages entry needs a route starting with / and a workspace-relative entryFile.');
      continue;
    }
    const entry = item.entryFile.replace(/\\/g, '/');
    const relative = path.relative(rootDir, path.resolve(rootDir, entry));
    if (path.isAbsolute(entry) || /^[A-Za-z]:/.test(entry) || relative === '..'
      || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) || !/\.(?:jsx|tsx|vue)$/.test(entry)) {
      errors.push(`Ignoring page entry outside the workspace or unsupported source type: ${item.entryFile}`);
      continue;
    }
    if (routes.has(item.route)) {
      errors.push(`Ignoring duplicate page route: ${item.route}`);
      continue;
    }
    routes.add(item.route);
    pages.push({ route: item.route, entryFile: relative });
  }
  return { pages, errors };
}

/** Missing entries do not prevent normal file linting; report them in the output channel. */
export async function existingPageEntries(pages: readonly SemanticPageConfiguration[], rootDir: string): Promise<{ files: string[]; errors: string[] }> {
  const files: string[] = [];
  const errors: string[] = [];
  const root = await fs.realpath(rootDir);
  for (const page of pages) {
    const file = path.resolve(rootDir, page.entryFile);
    try {
      const actual = await fs.realpath(file);
      const relative = path.relative(root, actual);
      if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)
        || !(await fs.stat(actual)).isFile()) throw new Error('Entry is not a file inside this workspace.');
      files.push(file);
    } catch {
      errors.push(`Page ${page.route}: entry is missing or outside this workspace: ${page.entryFile}`);
    }
  }
  return { files: [...new Set(files)], errors };
}
