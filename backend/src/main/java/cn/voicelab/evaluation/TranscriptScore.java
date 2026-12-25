package cn.voicelab.evaluation;

import java.text.Normalizer;
import java.util.Locale;

// 使用最终识别事件，不把助手的回答文本或空记录当成识别证据。
record TranscriptScore(int edits,int length) {
    static TranscriptScore compare(String reference,String observed){
        if(reference==null||observed==null||reference.length()>4000||observed.length()>8000)return null;
        int[] a=chars(reference),b=chars(observed);
        if(a.length==0||b.length==0)return null;
        int[] row=new int[a.length+1];
        for(int j=0;j<row.length;j++)row[j]=j;
        for(int i=0;i<b.length;i++){
            int diag=row[0];row[0]=i+1;
            for(int j=1;j<=a.length;j++){
                int top=row[j];
                row[j]=Math.min(Math.min(top,row[j-1])+1,diag+(a[j-1]==b[i]?0:1));
                diag=top;
            }
        }
        return new TranscriptScore(row[a.length],a.length);
    }
    private static int[] chars(String s){
        return Normalizer.normalize(s,Normalizer.Form.NFKC).toLowerCase(Locale.ROOT).codePoints()
                .filter(Character::isLetterOrDigit).toArray();
    }
}
