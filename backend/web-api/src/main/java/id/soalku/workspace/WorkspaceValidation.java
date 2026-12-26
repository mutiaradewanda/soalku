package id.soalku.workspace;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.HashSet;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

final class WorkspaceValidation {
    private WorkspaceValidation() {}
    static ResponseStatusException bad(String message) {return new ResponseStatusException(HttpStatus.BAD_REQUEST,message);}
    static void object(JsonNode n, int limit) {if(n==null||!n.isObject()||n.toString().length()>limit) throw bad("Data tidak valid atau terlalu besar.");}
    static String text(JsonNode n,String key,int max) {
        JsonNode v=n.path(key);if(!v.isTextual()||v.asText().isBlank()||v.asText().length()>max) throw bad("Field "+key+" tidak valid.");return v.asText().strip();
    }
    static long id(JsonNode n) {if(!n.path("id").isIntegralNumber()||!n.path("id").canConvertToLong()||n.path("id").asLong()<=0||n.path("id").asLong()>9007199254740991L)throw bad("ID tidak valid.");return n.path("id").asLong();}
    static String level(JsonNode n) {String s=text(n,"tingkat",3);if(!s.matches("SD|SMP|SMA"))throw bad("Jenjang tidak valid.");return s;}
    static void question(JsonNode n) {
        object(n,70000);id(n);text(n,"pertanyaan",12000);
        String difficulty=text(n,"tingkatKesulitan",10);if(!difficulty.matches("MUDAH|SEDANG|SULIT"))throw bad("Kesulitan tidak valid.");
        var opts=n.path("opsi");if(!opts.isArray()||opts.size()<2||opts.size()>5)throw bad("Jumlah opsi tidak valid.");
        var labels=new HashSet<String>();int correct=0;
        for(var o:opts){object(o,7000);String l=text(o,"label",1);if(!l.matches("[A-E]")||!labels.add(l))throw bad("Label opsi tidak valid.");text(o,"teks",5000);if(!o.path("isBenar").isBoolean())throw bad("Status jawaban tidak valid.");if(o.path("isBenar").asBoolean())correct++;}
        if(correct!=1)throw bad("Setiap soal harus memiliki tepat satu jawaban benar.");
    }
    static void module(JsonNode n,long id,String level) {
        object(n,2_000_000);if(id(n)!=id||!level(n).equals(level))throw bad("ID atau jenjang materi tidak sesuai.");
        text(n,"judul",255);text(n,"mataPelajaran",150);
        var parts=n.path("bagianMateri");if(!parts.isArray()||parts.size()>100)throw bad("Bagian materi tidak valid.");
        var sectionIds=new HashSet<Long>();var questionIds=new HashSet<Long>();
        for(var part:parts){object(part,1_000_000);long sid=id(part);if(!sectionIds.add(sid)||part.path("materiId").asLong()!=id)throw bad("Bagian materi tidak sesuai.");text(part,"judulBagian",500);
            var questions=part.path("generatedSoal");if(questions.isMissingNode()||questions.isNull())continue;if(!questions.isArray()||questions.size()>100)throw bad("Daftar soal tidak valid.");
            for(var q:questions){question(q);if(!questionIds.add(id(q))||q.path("bagianMateriId").asLong()!=sid)throw bad("ID soal berulang atau bagian tidak sesuai.");}
        }
    }
    static void bankQuestion(JsonNode q){question(q);level(q);text(q,"mataPelajaran",150);text(q,"topik",255);text(q,"modulAsal",255);text(q,"pembahasan",12000);text(q,"tanggalDibuat",80);}
}
