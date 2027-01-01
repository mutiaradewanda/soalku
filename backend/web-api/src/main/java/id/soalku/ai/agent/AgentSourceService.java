package id.soalku.ai.agent;

import id.soalku.extraction.DocumentExtractor;
import id.soalku.extraction.ExtractionFailure;
import id.soalku.material.MaterialStorage;
import org.apache.pdfbox.Loader;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import static id.soalku.ai.agent.AgentDtos.*;
import static id.soalku.ai.agent.AgentRunDtos.*;

/** Teacher-uploaded private source ledger; immutable original is never a public URL. */
@Service
class AgentSourceService implements AgentDocumentTools.SourceStore {
    private final AgentRunRepository repository;
    private final MaterialStorage storage;
    private final DocumentExtractor extractor;
    AgentSourceService(AgentRunRepository repository,MaterialStorage storage,DocumentExtractor extractor){
        this.repository=repository;this.storage=storage;this.extractor=extractor;
    }
    SourceInfo upload(long owner,String filename,byte[] bytes){
        if(filename==null||filename.isBlank()||filename.length()>255||!filename.matches("[^/\\\\\\p{Cntrl}]+")
                ||bytes==null||bytes.length==0||bytes.length>DocumentExtractor.MAX_BYTES)
            throw AgentRunException.bad("INVALID_SOURCE","Pilih berkas PDF, DOCX atau teks yang valid (maksimal 10 MB).");
        filename=filename.strip();String lower=filename.toLowerCase(Locale.ROOT);
        String kind=lower.endsWith(".pdf")?"PDF":lower.endsWith(".docx")?"DOCX":lower.endsWith(".txt")?"TEXT":null;
        if(kind==null)throw AgentRunException.bad("INVALID_SOURCE","Format yang didukung: PDF, DOCX, TXT.");
        int pages=validate(kind,filename,bytes);
        String provider=kind.equals("TEXT")?"DB":storage.provider();
        var reserved=repository.reserveSource(owner,filename,kind,bytes.length,AgentRunRepository.hash(bytes),pages,provider,kind.equals("TEXT")?bytes:null);
        if(reserved.info().status().equals("READY"))return reserved.info();
        reserved=repository.renewUpload(owner,reserved.info().id());
        if(reserved.info().status().equals("READY"))return reserved.info();
        try {
            storage.publishAgentSource(owner,reserved.info().id(),kind,bytes);
            // Confirm exact content before marking the ledger ready; never trust a successful status alone.
            byte[] actual=storage.read(provider,reserved.objectKey(),bytes.length);
            if(!Arrays.equals(actual,bytes))throw new IOException("Source content mismatch");
        } catch(IOException|RuntimeException ex){
            LoggerFactory.getLogger(getClass()).atWarn().addKeyValue("event","agent.source_upload_deferred")
                    .addKeyValue("source_id",reserved.info().id()).log("Private source upload can be safely retried");
            throw AgentRunException.unavailable();
        }
        var ready=repository.readySource(owner,reserved.info().id(),pages).info();
        LoggerFactory.getLogger(getClass()).atInfo().addKeyValue("event","agent.source_ready").addKeyValue("source_id",ready.id())
                .addKeyValue("bytes",ready.sizeBytes()).log("Private teacher source persisted");
        return ready;
    }
    /** Direct browser upload to the same private Supabase bucket avoids proxy payload/time limits. */
    SourceReservation reserveCloud(long owner,SourceUploadRequest request){
        if(!storage.provider().equals("SUPABASE"))throw AgentRunException.conflict("DIRECT_UPLOAD_UNSUPPORTED","Penyimpanan lokal mendukung unggahan kecil melalui API.");
        if(request==null||request.filename()==null||request.filename().isBlank()||request.filename().length()>255
                ||!request.filename().matches("[^/\\\\\\p{Cntrl}]+")||request.sizeBytes()==null||request.sizeBytes()<1
                ||request.sizeBytes()>DocumentExtractor.MAX_BYTES||request.sha256()==null||!request.sha256().matches("[a-f0-9]{64}"))
            throw AgentRunException.bad("INVALID_SOURCE","Metadata sumber tidak valid.");
        String name=request.filename().strip(), lower=name.toLowerCase(Locale.ROOT);
        String kind=lower.endsWith(".pdf")?"PDF":lower.endsWith(".docx")?"DOCX":null;
        if(kind==null)throw AgentRunException.bad("INVALID_SOURCE","Unggahan langsung mendukung PDF/DOCX.");
        var row=repository.reserveSource(owner,name,kind,request.sizeBytes(),request.sha256(),0,"SUPABASE",null);
        if(row.info().status().equals("READY"))return new SourceReservation(row.info(),null);
        row=repository.renewUpload(owner,row.info().id());
        if(row.info().status().equals("READY"))return new SourceReservation(row.info(),null);
        try{return new SourceReservation(row.info(),storage.signedAgentUpload(row.objectKey()));}
        catch(IOException ex){throw AgentRunException.unavailable();}
    }
    SourceInfo finalizeCloud(long owner,UUID id){
        var row=repository.reservedSource(owner,id);
        if(!row.provider().equals("SUPABASE"))throw AgentRunException.bad("INVALID_SOURCE","Sumber bukan unggahan Cloud.");
        if(row.info().status().equals("READY"))return row.info();
        if(!row.info().status().equals("UPLOADING"))throw AgentRunException.conflict("SOURCE_CLEANUP","Sumber sedang dibersihkan.");
        byte[] bytes;
        try{bytes=storage.read("SUPABASE",row.objectKey(),row.info().sizeBytes());}
        catch(IOException ex){throw AgentRunException.conflict("SOURCE_NOT_UPLOADED","Unggahan belum tersedia atau tidak sesuai batas ukuran.");}
        if(bytes.length!=row.info().sizeBytes()||!AgentRunRepository.hash(bytes).equals(row.info().sha256()))
            throw AgentRunException.conflict("SOURCE_CHANGED","Isi unggahan tidak cocok dengan checksum.");
        int pages=validate(row.info().kind(),row.info().filename(),bytes);
        return repository.readySource(owner,id,pages).info();
    }
    void cleanOne(){
        repository.claimSourceCleanup().ifPresent(row->{
            try{
                storage.deleteAgentSource(row.owner(),row.info().id(),row.info().kind(),row.provider());
                repository.cleanedSource(row);
            }catch(IOException|RuntimeException ex){
                LoggerFactory.getLogger(getClass()).atWarn().addKeyValue("event","agent.source_cleanup_deferred")
                        .addKeyValue("source_id",row.info().id()).log("Unused source cleanup deferred");
            }
        });
    }
    private int validate(String kind,String filename,byte[] bytes){
        try {
            if(kind.equals("TEXT")){
                if(bytes.length>400_000)throw AgentRunException.bad("SOURCE_LIMIT","Materi teks maksimal 400 KB.");
                String text=StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
                if(text.isBlank()||text.length()>100_000||text.indexOf(0)>=0)throw AgentRunException.bad("INVALID_SOURCE","Materi teks kosong atau melebihi batas.");
                return 0;
            }
            int pages=0;
            if(kind.equals("PDF")){
                try(var pdf=Loader.loadPDF(bytes)){
                    pages=pdf.getNumberOfPages();
                    if(pdf.isEncrypted()||pages<1||pages>200)throw AgentRunException.bad("SOURCE_LIMIT","PDF harus tanpa password dan 1–200 halaman.");
                }
            }
            // Real existing bounded extractor verifies format, decompression and content.
            try { extractor.extractText(filename,bytes); }
            catch(ExtractionFailure ex){if(!kind.equals("PDF")||!ex.code().equals("EMPTY_DOCUMENT"))throw ex;}
            return pages;
        }catch(IOException|ExtractionFailure ex){throw AgentRunException.bad("INVALID_SOURCE","Berkas tidak dapat dibaca atau melebihi batas ekstraksi.");}
    }
    @Override public Source metadata(long ownerId,String sourceId,Duration remaining){
        try{return repository.source(ownerId,UUID.fromString(sourceId)).source();}
        catch(IllegalArgumentException|AgentRunException ex){throw new AgentFailure("SOURCE_FORBIDDEN",false);}
    }
    @Override public byte[] read(long ownerId,String sourceId,int maximumBytes,Duration remaining){
        if(remaining.isNegative()||remaining.isZero())throw new AgentFailure("DEADLINE",false);
        try{
            UUID id=UUID.fromString(sourceId);
            var row=repository.source(ownerId,id);
            if(row.info().sizeBytes()>maximumBytes)throw new AgentFailure("SOURCE_LIMIT",false);
            return row.provider().equals("DB")?repository.text(ownerId,id,maximumBytes):storage.read(row.provider(),row.objectKey(),maximumBytes);
        }catch(IOException ex){throw new AgentFailure("SOURCE_UNAVAILABLE",false);}
        catch(IllegalArgumentException|AgentRunException ex){throw new AgentFailure("SOURCE_FORBIDDEN",false);}
    }
}
