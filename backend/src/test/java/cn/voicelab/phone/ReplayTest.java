package cn.voicelab.phone;

import cn.voicelab.common.Problem;
import org.junit.jupiter.api.Test;
import java.nio.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class ReplayTest {
    private static byte[] sample(){
        ByteBuffer b=ByteBuffer.allocate(1024).order(ByteOrder.LITTLE_ENDIAN);
        b.putInt(0xa1b2c3d4);b.position(20);b.putInt(101);
        for(int i:new int[]{0,2,1,2}){
            b.putInt(1).putInt(i==1?60000:i*20000).putInt(200).putInt(200);
            int start=b.position();
            b.order(ByteOrder.BIG_ENDIAN);b.put((byte)0x45);b.put(start+9,(byte)17);
            b.position(start+24);b.putShort((short)180).putShort((short)0);
            b.put((byte)0x80).put((byte)0).putShort((short)(65535+i)).putInt(160*i).putInt(8);
            b.position(start+200);b.order(ByteOrder.LITTLE_ENDIAN);
        }
        return Arrays.copyOf(b.array(),b.position());
    }
    @Test void checksArrivalWrapDuplicateAndReordering(){
        var streams=Capture.read(sample());assertEquals(1,streams.size());
        var packets=streams.get(0);
        var a=Replay.play(packets,new Replay.Settings(0,0,0,80,12));
        assertEquals(0,a.gaps());assertEquals(1,a.duplicate());assertEquals(1,a.recovered());
        assertArrayEquals(a.reference(),a.received());
        var b=Replay.play(packets,new Replay.Settings(0,0,0,10,12));
        assertEquals(1,b.late());assertEquals(0,b.recovered());
        var c=Replay.play(packets,new Replay.Settings(0,100,0,80,12));
        assertEquals(3,c.lost());assertArrayEquals(new short[c.received().length],c.received());
    }
    @Test void rejectsIncompletePcap(){
        byte[] valid=sample();
        assertThrows(Problem.class,()->Capture.read(Arrays.copyOf(valid,valid.length-1)));
        assertThrows(Problem.class,()->Capture.read(new byte[12]));
    }
}
