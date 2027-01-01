package cn.voicelab;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class VoiceApplication {
    public static void main(String[] args) {
        if(args.length==1&&"--fixed-media-child".equals(args[0])){
            cn.voicelab.jobs.probe.media.MediaChild.run();
            return;
        }
        SpringApplication.run(VoiceApplication.class, args);
    }
}
