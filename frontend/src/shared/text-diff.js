export const normalized=text=>String(text||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{Nd}]/gu,'')
export const same=(a,b)=>normalized(a)===normalized(b)
// 小片段对齐到字符。超长文本退回首尾定位，避免渲染一次对比占满浏览器。
export function changedLetters(a,b){
 const left=Array.from(String(a||'')),right=Array.from(String(b||''))
 const project=data=>data.flatMap((c,i)=>{const s=normalized(c);return s?[{s,i}]:[]})
 const x=project(left),y=project(right),m=x.length,n=y.length
 const l=new Set(x.map(v=>v.i)),r=new Set(y.map(v=>v.i))
 const keep=(i,j)=>{l.delete(x[i].i);r.delete(y[j].i)}
 let prefix=0,tail=0
 while(prefix<Math.min(m,n)&&x[prefix].s===y[prefix].s){keep(prefix,prefix);prefix++}
 while(prefix+tail<Math.min(m,n)&&x[m-1-tail].s===y[n-1-tail].s){tail++;keep(m-tail,n-tail)}
 const w=n-prefix-tail,h=m-prefix-tail
 if(w*h<=90000&&w&&h){
  const d=Array.from({length:h+1},()=>new Uint16Array(w+1))
  for(let i=1;i<=h;i++)for(let j=1;j<=w;j++)
   d[i][j]=x[i-1+prefix].s===y[j-1+prefix].s?1+d[i-1][j-1]:Math.max(d[i-1][j],d[i][j-1])
  for(let i=h,j=w;i>0&&j>0;){
   if(x[i-1+prefix].s===y[j-1+prefix].s){keep(i-1+prefix,j-1+prefix);i--;j--}
   else if(d[i-1][j]>=d[i][j-1])i--
   else j--
  }
 }
 const caution=(chars,indices)=>/[不没未别无否勿莫零一二三四五六七八九十两百千万元亿\d]/u.test([...indices].map(k=>chars[k]).join(''))
 return {left:l,right:r,changed:!same(a,b),sensitive:caution(left,l)||caution(right,r)}
}
