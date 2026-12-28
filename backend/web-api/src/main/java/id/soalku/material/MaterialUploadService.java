package id.soalku.material;

import id.soalku.core.*;
import id.soalku.extraction.*;
import id.soalku.persistence.auth.PenggunaRepository;
import id.soalku.persistence.material.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import org.slf4j.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.*;
import org.springframework.security.access.AccessDeniedException;

@Service
public class MaterialUploadService {
    private static final Logger log = LoggerFactory.getLogger(MaterialUploadService.class);
    private final DocumentExtractor extractor;
    private final MaterialStorage storage;
    private final PenggunaRepository users;
    private final MateriRepository materials;
    private final BagianMateriRepository sections;
    private final GambarMateriRepository images;
    private final TransactionTemplate transactions;

    public record ImageResult(Long id,Long bagianMateriId) { }
    public record SectionResult(Long id,String judul,int urutan,List<ImageResult> gambar) { }
    public record UploadResult(Long id,String judul,Jenjang jenjang,List<SectionResult> bagian,
                               List<String> peringatan,boolean duplikat) { }

    public MaterialUploadService(DocumentExtractor extractor,MaterialStorage storage,PenggunaRepository users,
                                 MateriRepository materials,BagianMateriRepository sections,GambarMateriRepository images,
                                 PlatformTransactionManager manager) {
        this.extractor=extractor; this.storage=storage; this.users=users; this.materials=materials;
        this.sections=sections; this.images=images; this.transactions=new TransactionTemplate(manager);
    }

    public UploadResult upload(Long owner,String title,Jenjang level,String filename,byte[] bytes) {
        if (title == null || title.isBlank() || title.strip().length()>255 || level == null)
            throw new MaterialFailure(400,"INVALID_METADATA","Judul wajib diisi (maksimal 255 karakter); jenjang harus SD atau SMP.");
        String normalizedTitle=title.strip();
        var extracted=extractor.extract(filename,bytes);
        String extension=filename.toLowerCase(Locale.ROOT).endsWith(".pdf") ? "pdf" : "docx";
        String directory="materi/"+owner+"/"+digest(bytes,normalizedTitle,level);
        String originalPath=directory+"/original."+extension;
        var assets=new LinkedHashMap<String,byte[]>();
        assets.put("original."+extension,bytes);
        for (int section=0;section<extracted.sections().size();section++) {
            var pictures=extracted.sections().get(section).images();
            for (int image=0;image<pictures.size();image++) assets.put(imageName(section,image),pictures.get(image));
        }
        var staged=storage.stage(assets);
        try {
            final MaterialStorage.Published cloudPublished;
            final Long verifiedLocalId;
            if(storage.provider().equals("SUPABASE")) {
                if(users.findById(owner).filter(user->user.getRole()==Role.SISWA).isEmpty()) throw new AccessDeniedException("Only SISWA can upload");
                var previous=materials.findByFilePath(originalPath);
                if(previous.isPresent()&&previous.get().getStorageProvider().equals("LOCAL")) {
                    verifiedLocalId=previous.get().getId();
                    // Do not reinterpret legacy question image references through a different parser version.
                    var oldImages=images.findByMateriIdOrderById(previous.get().getId()).stream()
                            .map(GambarMateriEntity::getFilePath).collect(java.util.stream.Collectors.toSet());
                    var newImages=assets.keySet().stream().filter(name->name.startsWith("images/"))
                            .map(name->directory+"/"+name).collect(java.util.stream.Collectors.toSet());
                    if(!oldImages.equals(newImages)) throw new MaterialFailure(409,"STORAGE_CONFLICT","Struktur materi lama berbeda.");
                    try {
                        for(var asset:assets.entrySet()) if(!Arrays.equals(asset.getValue(),
                                storage.read("LOCAL",directory+"/"+asset.getKey(),asset.getValue().length)))
                            throw new MaterialFailure(409,"STORAGE_CONFLICT","Isi materi lama berbeda.");
                    } catch(java.io.IOException failure) {
                        throw new MaterialFailure(409,"STORAGE_CONFLICT","Berkas lokal lama tidak dapat diverifikasi. Hubungi pengelola.");
                    }
                } else verifiedLocalId=null;
                // Immutable objects can safely be staged before taking the account lock.
                cloudPublished=storage.publish(staged,directory);
            } else {cloudPublished=null;verifiedLocalId=null;}
            return transactions.execute(status -> {
                // Serialize finalization for one owner. Different owners retain separate material identities.
                var user=users.lockForUpload(owner).orElseThrow(() -> new AccessDeniedException("Account unavailable"));
                if (user.getRole()!=Role.SISWA) throw new AccessDeniedException("Only SISWA can upload");
                var existing=materials.findByFilePath(originalPath);
                if (existing.isPresent()) {
                    var material=existing.get();
                    if(storage.provider().equals("SUPABASE")) {
                        if(material.getStorageProvider().equals("LOCAL")&&!Objects.equals(verifiedLocalId,material.getId()))
                            throw new MaterialFailure(409,"STORAGE_CONFLICT","Materi berubah saat unggah. Silakan coba kembali.");
                        // Identical remote bytes were verified before this short transaction.
                        material.promoteToSupabase();
                        materials.saveAndFlush(material);
                    } else if(material.getStorageProvider().equals("SUPABASE")) {
                        throw new MaterialFailure(503,"STORAGE_UNAVAILABLE","Penyimpanan materi tidak tersedia. Silakan coba kembali.");
                    }
                    return response(material,extracted.warnings(),true);
                }
                var published=cloudPublished!=null?cloudPublished:storage.publish(staged,directory);
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override public void afterCompletion(int completion) {
                        storage.transactionCompleted(published,completion);
                    }
                });
                var material=materials.saveAndFlush(new MateriEntity(normalizedTitle,originalPath,owner,level,storage.provider()));
                for (int section=0;section<extracted.sections().size();section++) {
                    var parsed=extracted.sections().get(section);
                    var entity=sections.saveAndFlush(new BagianMateriEntity(material.getId(),parsed.title(),parsed.text(),section+1));
                    for (int image=0;image<parsed.images().size();image++)
                        images.save(new GambarMateriEntity(material.getId(),entity.getId(),directory+"/"+imageName(section,image)));
                }
                images.flush();
                return response(material,extracted.warnings(),false);
            });
        } finally { storage.discard(staged); }
    }

    private UploadResult response(MateriEntity material,List<String> warnings,boolean duplicate) {
        var allImages=images.findByMateriIdOrderById(material.getId());
        var allSections=sections.findByMateriIdOrderByUrutan(material.getId());
        var result=allSections.stream().map(section -> new SectionResult(section.getId(),section.getJudulBagian(),section.getUrutan(),
                allImages.stream().filter(image -> section.getId().equals(image.getBagianMateriId()))
                        .map(image -> new ImageResult(image.getId(),image.getBagianMateriId())).toList())).toList();
        log.atInfo().addKeyValue("event","material.upload_persisted").addKeyValue("owner_id",material.getDiunggahOleh())
                .addKeyValue("material_id",material.getId()).addKeyValue("sections",result.size())
                .addKeyValue("images",allImages.size()).addKeyValue("duplicate",duplicate).log("Material upload persisted");
        return new UploadResult(material.getId(),material.getJudul(),material.getJenjang(),result,warnings,duplicate);
    }
    private static String imageName(int section,int image) { return "images/section-"+(section+1)+"-image-"+(image+1)+".png"; }
    private static String digest(byte[] bytes,String title,Jenjang level) {
        try {
            var hash=MessageDigest.getInstance("SHA-256");
            byte[] titleBytes=title.getBytes(StandardCharsets.UTF_8);
            hash.update(java.nio.ByteBuffer.allocate(4).putInt(bytes.length).array()); hash.update(bytes);
            hash.update(java.nio.ByteBuffer.allocate(4).putInt(titleBytes.length).array()); hash.update(titleBytes);
            hash.update(level.name().getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash.digest());
        } catch (NoSuchAlgorithmException failure) { throw new IllegalStateException("Java 21 requires SHA-256",failure); }
    }
}
