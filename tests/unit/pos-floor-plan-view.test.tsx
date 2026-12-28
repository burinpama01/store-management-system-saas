// @vitest-environment jsdom
import {render,screen,fireEvent,act} from '@testing-library/react';
import {describe,it,expect,vi} from 'vitest';import '../setup/react';
const m=vi.hoisted(()=>({load:vi.fn()}));
vi.mock('@/app/pos/floor-plan-pos-actions',()=>({loadPosFloorPlanAction:m.load}));
import {TablesPanel} from '@/app/pos/unified/TablesPanel';
const tables=[{id:'a',number:'1',status:'available' as const},{id:'b',number:'2',status:'occupied' as const}];
describe('POS floor entry point',()=>{it('map lists placed/unplaced tables and uses explicit selection and printing callbacks without financial action',async()=>{m.load.mockResolvedValue({ok:true,snapshot:{storeId:'s',revision:1,checkedAt:'2026-12-27T00:00:00Z',billDataStale:false,tables,plan:{zones:[{id:'z',name:'ห้องหลัก',width:300,height:200,objects:[{kind:'table',id:'p',tableId:'a',x:20,y:20,width:120,height:90,rotation:0,shape:'rect'}]}]}}});const select=vi.fn(),print=vi.fn();await act(async()=>{render(<TablesPanel storeId="s" active tables={tables} selectedTableId="a" onSelectTable={select} onQuickPrint={print}/>)});fireEvent.click(screen.getByRole('button',{name:'ผังร้าน'}));expect(screen.getByRole('group',{name:'เลือกโซน'})).toBeVisible();expect(screen.getAllByText(/โต๊ะ 2/).length).toBeGreaterThan(0);const buttons=screen.getAllByRole('button',{name:'พิมพ์เร็ว'});fireEvent.click(buttons[0]);expect(print).toHaveBeenCalledWith('a');expect(select).not.toHaveBeenCalled();});});
