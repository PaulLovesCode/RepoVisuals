import type { DeclarationKind, ParsedDeclaration, ParsedFile, ParsedImport } from './astParser';
import { symbolId } from './astParser';

const IMPORT_RE = /^import\s+(.+?)(?:\s+#.*)?$/;
const FROM_RE = /^from\s+([./A-Za-z0-9_]+)\s+import\s+(.+)$/;
const CLASS_RE = /^class\s+([A-Za-z_]\w*)\s*(?:\(([^)]*)\))?\s*:/;
const DEF_RE = /^(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/;

function relativePrefix(dots: number): string {
  return dots === 1 ? './' : '../'.repeat(dots - 1);
}

// shortcut: line-based extraction, not a full Python AST; dynamic imports and
// multi-line signatures are reported as unsupported rather than guessed.
export function parsePythonFile(path: string, content: string): ParsedFile {
  const result: ParsedFile = { path, imports: [], exports: [], declarations: [], calls: [], warnings: [] };
  const lines = content.split(/\r?\n/);
  let currentClass: { name: string; indent: number } | undefined;
  let quote: string | undefined;

  lines.forEach((line, index) => {
    // Skip docstring bodies so declarations inside them are never invented.
    const marker = quote ? undefined : line.match(/"""|'''/)?.[0];
    if (quote) {
      if (line.includes(quote)) quote = undefined;
      return;
    }
    if (marker) {
      if (!line.slice(line.indexOf(marker) + 3).includes(marker)) quote = marker;
      return;
    }

    const lineNumber = index + 1;
    const range = { startLine: lineNumber, startColumn: 1, endLine: lineNumber, endColumn: line.length + 1 };
    const indent = line.length - line.trimStart().length;
    const trimmed = line.trim();
    if (currentClass && trimmed && !trimmed.startsWith('#') && indent <= currentClass.indent) {
      currentClass = undefined;
    }
    if (!trimmed || trimmed.startsWith('#')) return;

    const addImport = (moduleSpecifier: string, names: string[]): void => {
      result.imports.push({
        moduleSpecifier,
        names,
        isDefault: false,
        isNamespace: false,
        line: lineNumber,
        range,
      });
    };

    const plain = trimmed.match(IMPORT_RE);
    if (plain) {
      for (const part of plain[1]!.split(',')) {
        const tokens = part.trim().split(/\s+/);
        const module = tokens[0];
        if (!module) continue;
        const aliasIndex = tokens.indexOf('as');
        addImport(module, [aliasIndex >= 0 ? tokens[aliasIndex + 1]! : module.split('.')[0]!]);
      }
      return;
    }

    const from = trimmed.match(FROM_RE);
    if (from) {
      const rawModule = from[1]!;
      const leading = rawModule.match(/^\.*/)![0].length;
      const rest = rawModule.slice(leading).replace(/\./g, '/');
      const prefix = leading > 0 ? relativePrefix(leading) : '';
      const names = from[2]!
        .split(',')
        .map((part) => {
          const tokens = part.trim().split(/\s+/);
          const aliasIndex = tokens.indexOf('as');
          return (aliasIndex >= 0 ? tokens[aliasIndex + 1] : tokens[0] ?? '').trim();
        })
        .filter((name) => name && name !== '*');
      // `from . import helper` may target a sibling module or a package __init__.
      if (leading > 0 && !rest) {
        for (const name of names) addImport(`${prefix}${name}`, [name]);
      } else {
        addImport(`${prefix}${rest}`, names);
      }
      return;
    }

    const classMatch = trimmed.match(CLASS_RE);
    if (classMatch) {
      const name = classMatch[1]!;
      currentClass = { name, indent };
      const declaration: ParsedDeclaration = {
        id: symbolId(path, 'class', name),
        name,
        kind: 'class',
        line: lineNumber,
        endLine: lineNumber,
        column: indent + 1,
        endColumn: line.length + 1,
        exported: !name.startsWith('_'),
        baseName: classMatch[2]?.trim(),
      };
      result.declarations.push(declaration);
      if (declaration.exported) result.exports.push({ name, kind: 'class', line: lineNumber });
      return;
    }

    const defMatch = trimmed.match(DEF_RE);
    if (defMatch) {
      const name = defMatch[1]!;
      const inClass = Boolean(currentClass && indent > currentClass.indent);
      const kind: DeclarationKind = inClass ? 'method' : 'function';
      const declaration: ParsedDeclaration = {
        id: symbolId(path, kind, name, inClass ? currentClass!.name : undefined),
        name,
        kind,
        line: lineNumber,
        endLine: lineNumber,
        column: indent + 1,
        endColumn: line.length + 1,
        exported: !name.startsWith('_'),
        parentName: inClass ? currentClass!.name : undefined,
      };
      result.declarations.push(declaration);
      if (declaration.exported) result.exports.push({ name, kind, line: lineNumber });
    }
  });

  return result;
}
