import {esc} from '../ui.js'
import {changedLetters} from './text-diff.js'

function highlight(text,indices){
 if(!text)return '<span class="small">没有转写</span>'
 const chunks=[]
 let changed=false,run=''
 for(const [i,c] of Array.from(text).entries()){
  if(changed!==indices.has(i)){chunks.push(changed?'<mark>'+esc(run)+'</mark>':esc(run));run='';changed=!changed}
  run+=c
 }
 chunks.push(changed?'<mark>'+esc(run)+'</mark>':esc(run))
 return chunks.join('')
}

export function compareText(left,right){
 const d=changedLetters(left,right)
 return {sensitive:d.sensitive,changed:d.changed,left:highlight(left,d.left),right:highlight(right,d.right)}
}
