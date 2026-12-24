// 文件名按 Unicode 规范化后的完整名称精确匹配。支持电子表格粘贴和带引号的 UTF-8 CSV。
export const columns=['文件名','预期回答','标题','指令']
const fields=[['文件名','filename'],['预期回答','expected'],['标题','title'],['指令','instruction']]
export const keyOf=filename=>filename.trim().normalize('NFC')
export function parseManifest(source){
 const input=source.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
 if(!input.trim())return new Map()
 const delimiter=input.split('\n',1)[0].includes('\t')?'\t':','
 const rows=[]
 let data=[],text='',quoted=false,closed=false
 for(let i=0;i<=input.length;i++){
  const ch=input[i]??'\n'
  if(quoted){
   if(ch==='"'&&input[i+1]==='"'){text+='"';i++}
   else if(ch==='"'){quoted=false;closed=true}
   else text+=ch
   continue
  }
  if(ch==='\n'||ch===delimiter){
   data.push(text.trim());text='';closed=false
   if(ch==='\n'){
    if(data.some(Boolean))rows.push(data)
    data=[]
   }
  }else if(ch==='"'&&!text&&!closed)quoted=true
  else if(closed||ch==='"')throw new Error('清单引号格式错误，请使用 CSV 或制表符分列')
  else text+=ch
 }
 if(quoted)throw new Error('清单中有未结束的引号')
 if(!rows.length)return new Map()
 let order=[0,1,2,3]
 if(fields[0].includes(rows[0][0].toLowerCase())){
  const header=rows.shift().map(x=>x.toLowerCase())
  order=header.map(k=>fields.findIndex(names=>names.includes(k)))
  if(order.includes(-1)||new Set(order).size!==order.length)throw new Error('表头重复或列名不正确，请按模板填写')
 }
 const records=new Map()
 for(const row of rows){
  if(row.length>order.length)throw new Error('清单列数超出表头，含逗号的内容请加双引号')
  const values=['','','','']
  row.forEach((value,i)=>{values[order[i]]=value})
  const [filename,expected,title,instruction]=values,key=keyOf(filename)
  if(!key||records.has(key))throw new Error('清单文件名缺失或重复，请核对 '+filename)
  if(title.length>160||expected.length>400||instruction.length>1000)throw new Error(filename+' 的标题、预期或指令超过长度限制')
  records.set(key,{expected,title,instruction})
 }
 return records
}
