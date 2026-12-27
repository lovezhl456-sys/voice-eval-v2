// 只核对已有证据，不能把预览结果当作当前页面的依据。
export function consistent(snap,ctx){
 if(snap?.schema!==2||!snap.current)return false
 for(const [saved,v] of [[snap.current,ctx.view],[snap.baseline,ctx.prior]]){
  if(!saved&&!v)continue
  if(!saved||!v||saved.job!==v.job.id||saved.plan!==v.job.plan.signature||saved.rules!==v.job.plan.rules||
     saved.path!==v.job.plan.routeHash||saved.calls?.length!==v.rows.length)return false
  for(const [i,c] of saved.calls.entries()){
   const row=v.rows[i]
   if(row.row.sample!==c.sample||row.row.fingerprint!==c.fingerprint||row.row.round!==c.round||!c.pair||row.row.change!==c.pair.original)return false
   for(const x of row.cells){
    const proof=x.k==='a'?c.pair.a:c.pair.candidate
    if(!proof||proof.run!==(x.run?.id||'')||proof.target!==(x.run?.target||'')||proof.status!==(x.run?.status||'MISSING'))return false
    if(x.run&&(!proof.reading||proof.version!==v.job.names[x.run.target]||proof.verdict!==(x.v||'')||proof.reading.reused!==x.reused||
       proof.reading.id!==proof.run||proof.reading.input!==(x.input??null)||proof.reading.change!==x.official?.change||proof.reading.reason!==x.official?.reason||
       x.origin&&proof.source!==x.origin))return false
    if(x.side!==saved.slot)continue
    if(c.run!==proof.run||c.target!==proof.target||c.status!==proof.status||c.imported!==proof.reading.reused)return false
    if(!x.state)continue
    if(x.state.stamp!==c.proof?.stamp)return false
    if(!x.state.scan){
     // 基线未主动测量时仍有已存的要点与意见，不能因没有波形而跳过这些修订。
     for(const t of c.proof?.turns||[]){
      const rule=x.state.rubrics.find(r=>r.turn===t.turn),last=x.state.opinions.find(r=>r.turn===t.turn)
      if(t.rubric!==(rule?.revision||0)||t.lastReview!==(last?.revision||0))return false
     }
     continue
    }
    if(x.turns.length!==c.proof.turns.length)return false
    for(const t of x.turns){
     const proofTurn=c.proof.turns.find(item=>item.turn===t.turn)
     if(!proofTurn||proofTurn.rubric!==(t.rule?.revision||0)||proofTurn.lastReview!==(t.last?.revision||0)||
        proofTurn.localTask!==(x.current?.id||'')||proofTurn.judgeTask!==(t.judge?.id||''))return false
    }
   }
  }
 }
 return true
}
