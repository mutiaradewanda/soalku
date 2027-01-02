package id.soalku.bimbingan;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class TopicDetailsTest {
    @Test void groupedByQuestionTopicAndUnansweredIsIncorrect() throws Exception {
        var mapper=new ObjectMapper();var details=BimbinganService.topicDetails(mapper.readTree("""
            [{"id":1,"topik":"Jaringan","kunciJawabanIndex":0},{"id":2,"topik":" jaringan ","kunciJawabanIndex":1},
             {"id":3,"topik":"Komputasi","kunciJawabanIndex":0}]
            """),mapper.readTree("""
            {"1":{"selectedOpsiIndex":0},"2":{"selectedOpsiIndex":null},"3":{"selectedOpsiIndex":1}}
            """));
        assertEquals(java.util.List.of(new BimbinganDtos.RincianTopik("Jaringan",2,1),new BimbinganDtos.RincianTopik("Komputasi",1,0)),details);
    }
    @Test void teacherTopicAggregationWeightsEveryQuestionAndKeepsLevelsAndSubjectsSeparate(){
        var totals=new java.util.LinkedHashMap<BimbinganService.TopicKey,BimbinganDtos.EvaluasiTopik>();
        for(int i=0;i<101;i++){
            var detail=new BimbinganDtos.RincianTopik(i==0?"Aljabar":" aljabar ",2,1);
            var row=new BimbinganDtos.Hasil("session-"+i,java.time.Instant.EPOCH,"SMA",i==0?"Matematika":" matematika ",
                    detail.topik(),"ACAK",2,1,50,java.util.List.of(detail),true);
            BimbinganService.accumulateTopics(totals,row);
        }
        BimbinganService.accumulateTopics(totals,null);
        var separate=new BimbinganDtos.Hasil("another",java.time.Instant.EPOCH,"SMP","Matematika","Aljabar","ACAK",
                3,3,100,java.util.List.of(new BimbinganDtos.RincianTopik("Aljabar",3,3)),true);
        BimbinganService.accumulateTopics(totals,separate);
        assertEquals(java.util.List.of(new BimbinganDtos.EvaluasiTopik("SMA","Matematika","Aljabar",202,101),
                new BimbinganDtos.EvaluasiTopik("SMP","Matematika","Aljabar",3,3)),java.util.List.copyOf(totals.values()));
    }
}
