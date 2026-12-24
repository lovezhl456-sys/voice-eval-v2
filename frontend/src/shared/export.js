// 只接收调用方筛过的字段，表格导出防止单元格被解释为公式。
export function download(name,data,csv=false){
 const quote=value=>{
  const text=String(value??'').replaceAll('"','""')
  return '"'+(/^[\s]*[=+@-]/.test(text)?"'":'')+text+'"'
 }
 const content=csv?'\ufeff'+data.map(row=>row.map(quote).join(',')).join('\r\n'):JSON.stringify(data,null,2)
 saveBlob(name+(csv?'.csv':'.json'),new Blob([content],{type:csv?'text/csv;charset=utf-8':'application/json'}))
}
export function saveBlob(name,blob){
 const url=URL.createObjectURL(blob)
 const a=document.createElement('a')
 a.href=url;a.download=name;a.click()
 setTimeout(()=>URL.revokeObjectURL(url),1000)
}
