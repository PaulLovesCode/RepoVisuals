import ts from 'typescript';
import type { SourceRange } from '../../../shared/graph.types';
import { parsePythonFile } from './pythonParser';

export type DeclarationKind = 'function' | 'class' | 'method' | 'database_model' | 'api_route';

export interface ParsedImport {
  moduleSpecifier: string;
  names: string[];
  isDefault: boolean;
  isNamespace: boolean;
  line: number;
  range: SourceRange;
}

export interface ParsedExport {
  name: string;
  kind: DeclarationKind | 'variable' | 'other';
  line: number;
}

export interface ParsedDeclaration {
  id: string;
  name: string;
  kind: DeclarationKind;
  line: number;
  endLine: number;
  column: number;
  endColumn: number;
  exported: boolean;
  parentName?: string;
  /** Base class of a class declaration, used as evidence for ORM models. */
  baseName?: string;
}

export interface ParsedCall {
  name: string;
  line: number;
  range: SourceRange;
  enclosingName?: string;
}

export interface ParsedFile {
  path: string;
  imports: ParsedImport[];
  exports: ParsedExport[];
  declarations: ParsedDeclaration[];
  calls: ParsedCall[];
  warnings: string[];
}

interface VisitContext {
  className?: string;
  functionName?: string;
}

/** Stable IDs look like symbol:src/services/user.ts:function:getUser. */
export function symbolId(
  path: string,
  kind: DeclarationKind,
  name: string,
  parentName?: string,
): string {
  const label = kind === 'method' && parentName ? `${parentName}.${name}` : name;
  return `symbol:${path}:${kind}:${label}`;
}

function scriptKindFor(path: string): ts.ScriptKind {
  const lower = path.toLowerCase();
  if (lower.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (lower.endsWith('.jsx')) return ts.ScriptKind.JSX;
  if (/\.(ts|mts|cts)$/.test(lower)) return ts.ScriptKind.TS;
  return ts.ScriptKind.JS;
}

function messageText(message: string | ts.DiagnosticMessageChain): string {
  return typeof message === 'string' ? message : message.messageText;
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return ts.canHaveModifiers(node) && Boolean(ts.getModifiers(node)?.some((m) => m.kind === kind));
}

function isExported(node: ts.Node): boolean {
  return hasModifier(node, ts.SyntaxKind.ExportKeyword) || hasModifier(node, ts.SyntaxKind.DefaultKeyword);
}

/** Parse one file. Parse errors are reported as warnings, never thrown. */
export function parseFile(path: string, content: string): ParsedFile {
  if (/\.py$/i.test(path)) return parsePythonFile(path, content);
  const result: ParsedFile = {
    path,
    imports: [],
    exports: [],
    declarations: [],
    calls: [],
    warnings: [],
  };

  let sourceFile: ts.SourceFile;
  try {
    sourceFile = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true, scriptKindFor(path));
  } catch (error) {
    result.warnings.push(
      `Could not parse ${path}: ${error instanceof Error ? error.message : 'unknown error'}`,
    );
    return result;
  }

  // parseDiagnostics exists on SourceFile at runtime but is not in the public type.
  const diagnostics =
    (sourceFile as ts.SourceFile & { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics ?? [];
  if (diagnostics.length > 0) {
    const first = diagnostics[0]!;
    result.warnings.push(
      `${path}: ${diagnostics.length} parse issue(s); first: ${messageText(first.messageText)}`,
    );
  }

  const rangeOf = (node: ts.Node): SourceRange => {
    const start = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    const end = sourceFile.getLineAndCharacterOfPosition(node.getEnd());
    return {
      startLine: start.line + 1,
      startColumn: start.character + 1,
      endLine: end.line + 1,
      endColumn: end.character + 1,
    };
  };

  const addDeclaration = (
    node: ts.Node,
    name: string,
    kind: DeclarationKind,
    options: { parentName?: string; baseName?: string; exported?: boolean } = {},
  ): void => {
    const range = rangeOf(node);
    const exported = options.exported ?? isExported(node);
    result.declarations.push({
      id: symbolId(path, kind, name, options.parentName),
      name,
      kind,
      line: range.startLine,
      endLine: range.endLine,
      column: range.startColumn,
      endColumn: range.endColumn,
      exported,
      parentName: options.parentName,
      baseName: options.baseName,
    });
    if (exported) result.exports.push({ name, kind, line: range.startLine });
  };

  const addImport = (node: ts.Node, specifier: string, names: string[]): void => {
    result.imports.push({
      moduleSpecifier: specifier,
      names,
      isDefault: false,
      isNamespace: false,
      line: rangeOf(node).startLine,
      range: rangeOf(node),
    });
  };

  const visit = (node: ts.Node, context: VisitContext): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const names: string[] = [];
      let isDefault = false;
      let isNamespace = false;
      const clause = node.importClause;
      if (clause?.name) {
        names.push(clause.name.text);
        isDefault = true;
      }
      if (clause?.namedBindings) {
        if (ts.isNamespaceImport(clause.namedBindings)) {
          names.push(clause.namedBindings.name.text);
          isNamespace = true;
        } else {
          for (const element of clause.namedBindings.elements) names.push(element.name.text);
        }
      }
      result.imports.push({
        moduleSpecifier: node.moduleSpecifier.text,
        names,
        isDefault,
        isNamespace,
        line: rangeOf(node).startLine,
        range: rangeOf(node),
      });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      // Re-exports are dependencies too.
      const names = node.exportClause && ts.isNamedExports(node.exportClause)
        ? node.exportClause.elements.map((element) => element.name.text)
        : [];
      addImport(node, node.moduleSpecifier.text, names);
    } else if (
      ts.isCallExpression(node) &&
      node.arguments.length > 0 &&
      ts.isStringLiteral(node.arguments[0]) &&
      (ts.isIdentifier(node.expression) && node.expression.text === 'require' ||
        node.expression.kind === ts.SyntaxKind.ImportKeyword)
    ) {
      // CommonJS require() and dynamic import() are dependencies too.
      const parent = node.parent;
      const names = ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name) ? [parent.name.text] : [];
      addImport(node, node.arguments[0].text, names);
    } else if (ts.isCallExpression(node)) {
      const expression = node.expression;
      let name = '';
      if (ts.isIdentifier(expression)) {
        name = expression.text;
      } else if (ts.isPropertyAccessExpression(expression)) {
        name = expression.name.text;
      } else if (ts.isElementAccessExpression(expression) && ts.isStringLiteral(expression.argumentExpression)) {
        name = expression.argumentExpression.text;
      }
      if (name) {
        result.calls.push({
          name,
          line: rangeOf(node).startLine,
          range: rangeOf(node),
          enclosingName: context.functionName ?? context.className,
        });
      }
      // A route declaration is real source evidence, e.g. router.get('/users', ...).
      if (
        ts.isPropertyAccessExpression(expression) &&
        /^(get|post|put|patch|delete|use)$/i.test(expression.name.text) &&
        /^(router|app|server|api)$/i.test(expression.expression.getText(sourceFile)) &&
        node.arguments.length > 0 &&
        ts.isStringLiteral(node.arguments[0]) &&
        node.arguments[0].text.startsWith('/')
      ) {
        addDeclaration(node, `${expression.name.text.toUpperCase()} ${node.arguments[0].text}`, 'api_route');
      }
    } else if (ts.isFunctionDeclaration(node) && node.name) {
      addDeclaration(node, node.name.text, 'function');
    } else if (
      ts.isInterfaceDeclaration(node) &&
      node.name &&
      /(^|\/)(models?|db|database|schemas?)(\/|$)/i.test(path)
    ) {
      // Interfaces under models/ are real declarations; the model role is path-inferred.
      addDeclaration(node, node.name.text, 'database_model');
    } else if (ts.isClassDeclaration(node) && node.name) {
      const extendsType = node.heritageClauses
        ?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)
        ?.types[0]?.expression.getText(sourceFile);
      addDeclaration(node, node.name.text, 'class', { baseName: extendsType });
    } else if (ts.isMethodDeclaration(node) && ts.isClassDeclaration(node.parent)) {
      const name = node.name.getText(sourceFile).replace(/^['"]|['"]$/g, '');
      const decorators = ts.getDecorators(node) ?? [];
      const isRoute = decorators.some((decorator) => {
        const decoratorName = decorator.expression.getText(sourceFile);
        return /^@?(get|post|put|patch|delete|route|controller)$/i.test(decoratorName);
      });
      addDeclaration(node, name, isRoute ? 'api_route' : 'method', {
        parentName: context.className,
      });
    } else if (ts.isVariableStatement(node)) {
      const statementExported = isExported(node);
      for (const declaration of node.declarationList.declarations) {
        const initializer = declaration.initializer;
        if (!ts.isIdentifier(declaration.name) || !initializer) continue;
        if (!ts.isArrowFunction(initializer) && !ts.isFunctionExpression(initializer)) continue;
        addDeclaration(declaration, declaration.name.text, 'function', { exported: statementExported });
      }
    }

    let nextContext = context;
    if (ts.isClassDeclaration(node) && node.name) {
      nextContext = { className: node.name.text, functionName: undefined };
    } else if (ts.isMethodDeclaration(node)) {
      nextContext = { ...context, functionName: ts.isIdentifier(node.name) ? node.name.text : node.name.getText(sourceFile) };
    } else if (ts.isFunctionDeclaration(node) && node.name) {
      nextContext = { ...context, functionName: node.name.text };
    } else if (ts.isVariableStatement(node)) {
      const names = node.declarationList.declarations
        .filter((declaration) => ts.isIdentifier(declaration.name))
        .map((declaration) => (declaration.name as ts.Identifier).text);
      const hasFunction = node.declarationList.declarations.some(
        (declaration) =>
          declaration.initializer &&
          (ts.isArrowFunction(declaration.initializer) || ts.isFunctionExpression(declaration.initializer)),
      );
      if (hasFunction && names.length > 0) nextContext = { ...context, functionName: names[0] };
    }

    ts.forEachChild(node, (child) => visit(child, nextContext));
  };

  try {
    visit(sourceFile, {});
  } catch (error) {
    result.warnings.push(
      `Analysis of ${path} is partial: ${error instanceof Error ? error.message : 'unknown error'}`,
    );
  }

  return result;
}
