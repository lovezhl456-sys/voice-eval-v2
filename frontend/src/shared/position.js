// 仅保留本标签页刚刚打开的行。按记录链接恢复，避免筛选或分页后跳转到同位置的其他记录。
const positions=new Map()
export function rememberRow(event){
 const link=event.target.closest('main .table-wrap a[href^="#"]')
 if(!link||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return
 const box=link.closest('.table-wrap')
 positions.set(location.hash,{href:link.getAttribute('href'),row:link.dataset.rowKey,top:box.scrollTop,left:box.scrollLeft,
  offset:link.getBoundingClientRect().top-box.getBoundingClientRect().top,y:window.scrollY})
}
export function restoreRow(main){
 const key=location.hash
 const mark=positions.get(key)
 if(mark)positions.delete(key)
 const link=mark&&Array.from(main.querySelectorAll('.table-wrap a')).find(a=>a.getAttribute('href')===mark.href&&(!mark.row||a.dataset.rowKey===mark.row))
 if(!link){window.scrollTo(0,0);main.focus({preventScroll:true});return}
 const box=link.closest('.table-wrap')
 box.scrollTop=mark.top
 box.scrollLeft=mark.left
 box.scrollTop+=link.getBoundingClientRect().top-box.getBoundingClientRect().top-mark.offset
 window.scrollTo(0,mark.y)
 link.focus({preventScroll:true})
 // scrollTop 按像素取整，行坐标可含小数。边缘舍入不足一像素时保留原位置。
 const rect=link.getBoundingClientRect(),bounds=box.getBoundingClientRect()
 if(rect.bottom>Math.min(innerHeight,bounds.bottom)+1||rect.top<Math.max(0,bounds.top)-1)
  link.scrollIntoView({block:'nearest',inline:'nearest'})
}
