import { expect, it, vi } from 'vitest';
import fs from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';

function component(cached: (url?: string | null) => { uri: string | null; local: boolean } = url => ({ uri: url ?? null, local: false }), forget = vi.fn()) {
  const exports: Record<string, any> = {};
  const slots: any[] = []; let at = 0;
  const react = { createElement: (type: unknown, props: any, ...children: any[]) => ({ type, props, children }), useState:(first:any)=>{const i=at++;if(!(i in slots))slots[i]=first;return [slots[i],(value:any)=>{slots[i]=value}]},useEffect:()=>{} };
  const source = fs.readFileSync(new URL('../src/MenuCard.tsx', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText;
  vm.runInNewContext(code, { exports, require: (name: string) => {
    if (name === 'react') return react;
    if (name === './theme') return { theme: {} };
    if (name === './menu-image') return { useMenuImage: cached, forgetMenuImage: forget };
    if (name === './Motion') return { PressScale: 'PressScale' };
    if (name === 'react-native') return { Image:'Image',View: 'View', Text: 'Text', Pressable: 'Pressable', StyleSheet: { create: (styles: unknown) => styles } };
    throw new Error(name);
  } });
  return (props: any) => { at = 0; return exports.MenuCard(props); };
}
it('favorite and sale actions are independent even when sale is disabled', () => {
  const MenuCard=component();
  const onAdd = vi.fn(), onFavorite = vi.fn();
  const card = MenuCard({ name: 'บราวนี', price: '฿75', width: 170, favorite: false, available: false, disabled: true, onAdd, onFavorite });
  const favorite = card.children[0].children[1], sale = card.children[1];
  expect(favorite.props.disabled).toBeUndefined();
  expect(sale.props.disabled).toBe(true);
  favorite.props.onPress();
  expect(onFavorite).toHaveBeenCalledOnce();
  expect(onAdd).not.toHaveBeenCalled();
});
it('keeps selling by name after product image fails without adding auth headers',()=>{
  const MenuCard=component(), onAdd=vi.fn();
  const props={name:'ชา',price:'฿40',imageUrl:'https://cdn.example.test/tea.jpg',width:170,favorite:false,available:true,disabled:false,onAdd,onFavorite:vi.fn()};
  const image=MenuCard(props).children[1].children[0];
  expect(image.props.source).toEqual({uri:props.imageUrl,cache:'force-cache'});
  image.props.onError();
  const sale=MenuCard(props).children[1];
  expect(sale.children[0]).toBe(false);
  expect(sale.children[1].children[0]).toBe('ชา');
  sale.props.onPress();expect(onAdd).toHaveBeenCalledOnce();
});
it('shows how many of the item are already in the bill without changing the tap targets',()=>{
  const MenuCard=component();
  const props={name:'ชา',price:'฿40',width:170,favorite:false,available:true,disabled:false,onAdd:vi.fn(),onFavorite:vi.fn()};
  expect(MenuCard(props).children[2]).toBeNull();
  const badge=MenuCard({...props,count:3}).children[2];
  expect(badge.props.pointerEvents).toBe('none');
  expect(badge.children[0].children[0]).toBe(3);
  expect(MenuCard({...props,count:150}).children[2].children[0].children[0]).toBe('99+');
});
it('shows the local copy, falls back to the URL when the file is gone, and never loads the full picture while the copy is being made',()=>{
  const forget=vi.fn(); const url='https://cdn.example.test/tea.jpg';
  const props={name:'ชา',price:'฿40',imageUrl:url,width:170,favorite:false,available:true,disabled:false,onAdd:vi.fn(),onFavorite:vi.fn()};
  const MenuCard=component(()=>({uri:'file:///tea.img',local:true}),forget); const picture=()=>MenuCard(props).children[1].children[0];
  expect(picture().props.source).toEqual({uri:'file:///tea.img'});
  picture().props.onError(); expect(forget).toHaveBeenCalledWith(url);
  expect(picture().props.source.uri).toBe(url);
  expect(component(()=>({uri:null,local:false}))(props).children[1].children[0].type).toBe('View');
});
