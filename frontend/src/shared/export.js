// 只接收调用方筛过的字段，表格导出防止单元格被解释为公式。
export function download(name,data,csv=false){
 const quote=value=>{
  const text=String(value??'').replaceAll('"','""')
  return '"'+(/^[\s]*[=+@-]/.test(text)?"'":'')+text+'"'
 }
 const content=csv?'\ufeff'+data.map(row=>row.map(quote).join(',')).join('\r\n'):JSON.stringify(data,null,2)
 const url=URL.createObjectURL(new Blob([content],{type:csv?'text/csv;charset=utf-8':'application/json'}))
 const a=document.createElement('a')
 a.href=url;a.download=name+(csv?'.csv':'.json');a.click()
 setTimeout(()=>URL.revokeObjectURL(url),1000)
}
