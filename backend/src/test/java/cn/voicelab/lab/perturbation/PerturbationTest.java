package cn.voicelab.lab.perturbation;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import java.util.*;
import org.junit.jupiter.api.Test;
import static cn.voicelab.lab.perturbation.Probe.*;
import static org.junit.jupiter.api.Assertions.*;

class PerturbationTest {
    private final Perturbation probe=new Perturbation(new ProbeSources(null,null),null);
    private static Input input(Kind kind,int rate){
        return new Input(Examples.SOURCES.stream().map(Source::id).toList(),kind,42,rate,
                kind==Kind.NOISE?3000:0,false);
    }

    @Test void sameSeedSamePairAndRetrievableAudio(){
        var input=input(Kind.NOISE,40);
        var result=probe.preview(input);
        assertEquals(result,probe.preview(input));
        assertEquals(List.of(81,71,67),result.rows().stream().map(row->row.hits().size()).toList());
        assertEquals(3,result.comparable());
        assertEquals(29.67656053247,result.delta(),1e-8);
        var first=result.rows().getFirst();
        var original=probe.audio(input,result.stamp(),first.sample(),false);
        var modified=probe.audio(input,result.stamp(),first.sample(),true);
        assertArrayEquals(Examples.generate(Examples.SOURCES.getFirst()),Audio.decode(original));
        assertNotEquals(Json.hash(original),Json.hash(modified));
        assertEquals(first.changed(),Json.digest(List.of(VERSION,Json.hash(modified))));
        assertTrue(first.b().recovered()>0);
        assertThrows(Problem.class,()->probe.audio(input(Kind.DROP,40),result.stamp(),first.sample(),true));
        assertThrows(Problem.class,()->probe.audio(input,result.stamp(),"unrelated",true));
    }

    @Test void zeroHitsAndMissingDenominatorsAreNotSuccesses(){
        var none=probe.preview(input(Kind.NOISE,0));
        assertEquals(0,none.triggered());
        assertNull(none.delta());
        var silent=new short[Audio.SAMPLES];
        var unchanged=Disturbance.apply(silent,input(Kind.DROP,100));
        assertEquals(1,unchanged.selected());
        assertTrue(unchanged.hits().isEmpty());
        var noisy=Disturbance.apply(silent,input(Kind.NOISE,100));
        assertEquals(1,noisy.hits().size());
        assertNull(Detection.compare(noisy).lossB());
        var all=probe.preview(input(Kind.DROP,100));
        assertEquals(100.0,all.lossA());
        assertEquals(100.0,all.lossB());
        assertEquals(0,all.rows().getFirst().a().recovered());
        assertEquals(3,probe.preview(input(Kind.MULAW,100)).triggered());
    }

    @Test void sameSourceOnceAndNoInheritedConsent(){
        var candidate=new ProbeSources.Candidate(new Source("raw","t",300,false),"clip","same",null);
        var catalog=Map.of("raw",candidate,"copy",candidate);
        var input=new Input(List.of("raw","copy"),Kind.DROP,99,50,0,true);
        var groups=ProbeSources.group(input,catalog);
        assertEquals(1,groups.size());
        assertEquals(List.of("copy"),groups.getFirst().aliases());
        assertThrows(Problem.class,()->ProbeSources.group(input.withoutGrant(),catalog));
        assertThrows(Problem.class,()->new Input(List.of("raw"),Kind.DROP,0,50,900,true));
        assertThrows(Problem.class,()->new Input(List.of("raw","raw"),Kind.DROP,0,100,0,true));
    }

    @Test void sourceRestrictionsPropagateAcrossVersionsGroupsAndSpeakers(){
        var policy=new SourcePolicy();
        policy.annotation("approved","a".repeat(64),"","upload1","speaker","evaluation","false",true,"upload");
        policy.annotation("private","b".repeat(64),"","upload2","Speaker","holdout","false",true,"upload");
        policy.member("first","s1","USER","family","REGRESSION",false,"approved");
        policy.member("alias","s2","USER","family","REGRESSION",false,null);
        policy.member("private","s3","USER","used","REGRESSION",true,null);
        policy.member("free","s4","USER",null,null,false,null);
        policy.annotation("old","c".repeat(64),"","upload3","","train","true",true,"upload");
        policy.annotation("old","d".repeat(64),"","upload3","","evaluation","false",true,"upload");
        policy.finish();
        assertNull(policy.group("first",true));
        assertNull(policy.group("alias",false));
        assertNull(policy.group("private",false));
        assertNull(policy.group("d".repeat(64),true));
        assertNotNull(policy.group("free",false));
    }
}
