// 纯内存检查，不启动服务、不读取用户录音。
import assert from 'node:assert/strict'
import {matrix,independent,totals} from '../frontend/src/planning/scope.js'

const a={id:'a',kind:'ECHO',external:false,reserve:0}
const b={id:'b',kind:'CASCADE',external:true,reserve:0.013123}
const sampleIds=Array.from({length:8},(_,i)=>String(i))
const plan={mode:'DIRECT',samples:sampleIds,repeats:3}
const coverage={plain:7,prompted:8,languages:{0:'zh',1:'zh',2:'en',3:'id'}}
assert.deepEqual(independent(coverage,[a,b]),{min:7,max:8,text:'7–8'})
assert.equal(independent(coverage,[a]).min,7)
assert.equal(independent(coverage,[b]).min,8)
assert.equal(independent(null,[b]),null)
assert.equal(independent(coverage,[null,b]),null)
assert.deepEqual(totals(plan,[a,b],coverage),{
 fresh:48,reused:0,perVersion:24,versions:2,unknown:0,external:24,reserve:0.314952
})
assert.equal(totals(plan,[{...a,reserve:null}],coverage).reserve,null)
for(const invalid of ['', ' ', -1, false, Infinity, NaN]){
 assert.equal(totals(plan,[{...b,reserve:invalid}],coverage).reserve,null)
}
assert.equal(totals(plan,[{...b,reserve:'0'}],coverage).reserve,0)
assert.equal(independent({...coverage,plain:-1},[a]),null)
const grid=matrix(sampleIds.map((id,i)=>({id,mode:i===0?'MULTI':'SINGLE',labelScope:i===1?'ASR':null})),coverage)
assert.deepEqual(grid.rows.map(row=>row.total),[2,1,1,4])
assert.equal(grid.rows[0].counts[grid.columns.indexOf('多轮')],1)
assert.equal(grid.rows[0].counts[grid.columns.indexOf('原话识别')],1)
assert.equal(grid.rows[0].counts[grid.columns.indexOf('打断')],0)
const partial={...plan,basis:'job1',samples:['0'],selection:{job:'job1',runs:['1']}}
assert.deepEqual(totals(partial,[b],coverage),{
 fresh:1,reused:1,perVersion:1,versions:2,unknown:0,external:1,reserve:b.reserve
})
const step={target:b.id,slot:'B',sample:'0',round:2,reuse:false}
const confirmed=totals({...partial,steps:[step],estimate:b.reserve},[b],coverage)
assert.equal(confirmed.reused,1);assert.equal(confirmed.fresh,1)
assert.equal(confirmed.perVersion,1);assert.equal(confirmed.reserve,b.reserve)
const retry={...plan,selection:{job:'job1',runs:['2']},
 steps:[step,{...step,target:a.id,slot:'A',reuse:true}]}
assert.deepEqual(totals(retry,[a,b],coverage),{fresh:1,reused:1,perVersion:1,versions:2,unknown:0,external:1,reserve:b.reserve})
assert.equal(totals({...plan,basis:'job1'},[b],{...coverage,basisAttempts:2}).fresh,2)
assert.equal(totals({mode:'INBOUND',repeats:1,samples:[]},[a],null).fresh,1)
console.log('通过：覆盖矩阵、同源去重分母、遍次、复测与复用、未知价格、来电独立统计。')
