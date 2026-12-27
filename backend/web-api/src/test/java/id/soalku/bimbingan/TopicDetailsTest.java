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
}
