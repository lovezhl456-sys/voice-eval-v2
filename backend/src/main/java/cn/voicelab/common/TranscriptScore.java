package cn.voicelab.common;

import java.text.Normalizer;
import java.util.Locale;

// 预标核对和终稿评测共用字符口径。由调用方选择证据，不用空文字计算成绩。
public record TranscriptScore(int edits,int length) {
    public static TranscriptScore compare(String reference,String observed){
        if(reference==null||observed==null||reference.length()>4000||observed.length()>8000)return null;
        int[] a=chars(reference),b=chars(observed);
        if(a.length==0||b.length==0)return null;
        if(java.util.Arrays.equals(a,b))return new TranscriptScore(0,a.length);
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
    // 只解释可逐位对应的写法，不把数量、日期或专名改成等价答案。
    public static boolean digitNotation(String reference,String observed){
        if(reference==null||observed==null||reference.length()>4000||observed.length()>8000)return false;
        int[] a=chars(reference),b=chars(observed);
        if(a.length!=b.length)return false;
        boolean changed=false;
        for(int i=0;i<a.length;i++)if(a[i]!=b[i]){
            int k=digit(a[i]);
            if(k<0||k!=digit(b[i]))return false;
            changed=true;
        }
        return changed;
    }
    private static int digit(int ch){
        return ch>='0'&&ch<='9'?ch-'0':"零一二三四五六七八九".indexOf(ch);
    }
    private static int[] chars(String s){
        return Normalizer.normalize(s,Normalizer.Form.NFKC).toLowerCase(Locale.ROOT).codePoints()
                .filter(Character::isLetterOrDigit).toArray();
    }
}
