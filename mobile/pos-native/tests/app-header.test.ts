import { expect, it } from 'vitest';
import fs from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';

const read = (path: string) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
function component() {
  const exports: Record<string, any> = {};
  const react = { createElement: (type: unknown, props: any, ...children: any[]) => ({ type, props: props ?? {}, children }) };
  const code = ts.transpileModule(read('../src/AppHeader.tsx'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText;
  vm.runInNewContext(code, { exports, require: (name: string) => {
    if (name === 'react') return react;
    if (name === './theme') return { theme: { success: 'green', warning: 'amber' } };
    if (name === 'react-native') return { View: 'View', Text: 'Text', StyleSheet: { create: (styles: unknown) => styles } };
    throw new Error(name);
  } });
  return exports.AppHeader;
}
const nodes = (node: any): any[] => node && typeof node === 'object' ? [node, ...node.children.flatMap(nodes)] : [];
const texts = (tree: any) => nodes(tree).filter(n => n.type === 'Text').map(n => n.children.join(''));

it('shows the screen and store name on one line at every size', () => {
  const AppHeader = component();
  for (const compact of [true, false]) {
    const tree = AppHeader({ title: 'ขายสินค้า', storeName: 'ร้านกาแฟ', demo: false, compact });
    expect(texts(tree)).toEqual(['ขายสินค้า · ร้านกาแฟ']);
    expect(nodes(tree).find(n => n.type === 'Text').props.numberOfLines).toBe(1);
  }
  expect(texts(AppHeader({ title: 'ขายสินค้า', demo: false, compact: false }))).toEqual(['ขายสินค้า']);
});

it('replaces the loaded badge with a dot that screen readers can still read', () => {
  const tree = component()({ title: 'ขายสินค้า', storeName: 'ร้าน', demo: false, compact: false });
  const dot = nodes(tree).find(n => n.props.accessibilityLabel === 'ข้อมูลร้านโหลดแล้ว');
  expect(dot.type).toBe('View');
  expect(dot.children).toEqual([]);
});

it('keeps the demo badge text at every size', () => {
  const AppHeader = component();
  for (const compact of [true, false]) {
    const tree = AppHeader({ title: 'ขายสินค้า', storeName: 'ร้าน', demo: true, compact });
    expect(texts(tree)).toEqual(['ขายสินค้า · ร้าน', 'โหมดสาธิต']);
    expect(nodes(tree).some(n => n.props.accessibilityLabel === 'ข้อมูลร้านโหลดแล้ว')).toBe(false);
  }
});

it('the app uses this header and the shared one-row rule', () => {
  const app = read('../App.tsx');
  expect(app).toContain('demo={isDemo} compact={compact} />;');
  expect(app).toContain('inlineFilters: inline');
  expect(app).not.toContain('ข้อมูลร้านโหลดแล้ว');
});
