/**
 * A hook placed after an early return makes React throw "Rendered more hooks than during the
 * previous render" when that return is taken or left: it broke entering and leaving the admin
 * dashboard. Checks every component and hook under src/.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../src/', import.meta.url));

/** Hook calls that come after a return of the same component or hook, as "name:line". */
export function hooksAfterReturn(code: string, file = 'x.tsx'): string[] {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const inspect = (body: ts.Node) => {
    let returned = false;
    const walk = (node: ts.Node) => {
      if (ts.isFunctionLike(node)) return;
      if (ts.isCallExpression(node)) {
        const callee = ts.isPropertyAccessExpression(node.expression) ? node.expression.name : node.expression;
        if (returned && ts.isIdentifier(callee) && /^use([A-Z]|$)/.test(callee.text)) {
          found.push(`${callee.text}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
        }
      }
      ts.forEachChild(node, walk);
      if (ts.isReturnStatement(node)) returned = true;
    };
    ts.forEachChild(body, walk);
  };
  const visit = (node: ts.Node) => {
    if (ts.isFunctionLike(node) && 'body' in node && node.body && ts.isBlock(node.body)) inspect(node.body);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

test('the check finds a hook after an early return, and only that', () => {
  assert.deepEqual(hooksAfterReturn('function A(){ useState(1);\n if (x) return null;\n const f = useCallback(() => {}, []); return f }'), ['useCallback:3']);
  assert.deepEqual(hooksAfterReturn('function A(){ useEffect(() => { if (x) return; go(); }); const y = useMemo(() => { return 1 }); return y }'), []);
});

test('no component calls a hook after an early return', () => {
  const bad = (readdirSync(root, { recursive: true }) as string[])
    .filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.d.ts'))
    .flatMap((f) => hooksAfterReturn(readFileSync(root + f, 'utf8'), f).map((h) => `${f} ${h}`));
  assert.deepEqual(bad, []);
});
