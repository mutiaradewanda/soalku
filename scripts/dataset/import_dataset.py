#!/usr/bin/env python3
"""Deterministic Drive text -> auditable question import. No Gemini or network required.

Input manifest.json + texts/<drive_id>.json (exported by an authorized reader).
Outputs: status report, quarantine, staging CSV, and a strictly reviewed export.
Questions with only a trustworthy source key are STRUCTURE_VALID, not fact-checked.
"""
from __future__ import annotations
import argparse, csv, hashlib, json, re, unicodedata
from collections import Counter, defaultdict
from datetime import datetime, timezone
from fractions import Fraction
from pathlib import Path
from academic_review import review as independent_review
from academic_corrections import content_hash, CORRECTIONS, apply_classification_correction
from legacy_english import extract as extract_legacy_english, digest as english_digest, REVIEWED, HELD
from manual_review import REVIEWED as MANUAL_REVIEWED, CONTEXT_REVIEWED

ALIASES = {
    "Matematika": ["matematika","mtk"],
    "Bahasa Indonesia": ["bahasa indonesia", "b indonesia", "b.indonesia"],
    "Bahasa Inggris": ["bahasa inggris", "b inggris", "b.ingris", "b inggris"],
    "Bahasa Jawa": ["bahasa jawa","b jawa","b.jawa"],
    "Bahasa Arab": ["bahasa arab","b arab","b.arab"],
    "IPAS": ["ipas"], "IPA": ["ipa"], "IPS": ["ips"], "PPKn": ["ppkn", "pendidikan pancasila","pkn"],
    "PAI": ["pai", "pendidikan agama", "agama islam"],
    "Informatika": ["informatika"], "PJOK": ["pjok"], "Seni Budaya": ["seni budaya"],
    "Prakarya": ["prakarya"], "Fisika": ["fisika"], "Kimia": ["kimia"],
    "Biologi": ["biologi"], "Ekonomi": ["ekonomi"], "Geografi": ["geografi"],
    "Sosiologi": ["sosiologi"], "Sejarah": ["sejarah"],
}
BOUNDS={"SD":(1,6),"SMP":(7,9),"SMA":(10,12)}
NUM=re.compile(r"(?mi)^[ \t]*(?:soal[ \t]+)?\(?([1-9]\d{0,2})(?:[.)]\)?[ \t]*|[ \t]*:[ \t]*|(?=\s*$))(?=\S|\n)")
# A standalone 'Soal 1' header is accepted; bare "1" is not.
SOAL_HEADER=re.compile(r"(?mi)^[ \t]*soal[ \t]+([1-9]\d{0,2})(?:[ \t]*[:.][ \t]*|[ \t]+|(?=\n|$))")
OPT=re.compile(r"(?mi)^[ \t]*([A-E])[.\)][ \t]*")
KEY=re.compile(r"(?mi)^[ \t]*(?:kunci(?:[ \t]+jawaban)?|jawaban(?:[ \t]+(?:yang[ \t]+)?benar)?|answer)[ \t]*[:.\-]?[ \t]*([A-E])\b[ \t]*(?:[.)·:–-][ \t]*)?")
EXPL=re.compile(r"(?mi)^[ \t]*(?:pembahasan|penjelasan|alasan|explanation)[ \t]*:?[ \t]*")
SUMMARY=re.compile(r"(?mi)^[ \t]*(?:KUNCI JAWABAN|DAFTAR KUNCI JAWABAN|ANSWER KEY)[ \t]*[:]?\s*$")
REF=re.compile(r"(?mi)^[ \t]*(?:Rujukan soal|Daftar pustaka|Sumber rujukan|Rujukan dan peta topik|Sumber resmi)[ \t]*[:]?\s*$")
GRADE=re.compile(r"(?i)kelas\s*(1[0-2]|[1-9])(?:\s*[-–—]\s*(1[0-2]|[1-9]))?")
KEYED=re.compile(r"(?mi)^[ \t]*(\d{1,3})[.)][ \t]*([A-E])\b[ \t]*$")
def normal(t): return " ".join(unicodedata.normalize("NFKC",t).casefold().split())
def sha(t): return hashlib.sha256(t.encode()).hexdigest()
def subject(text):
    s=normal(text)
    for k,alias in ALIASES.items():
        if any(re.search(r"(?<!\w)"+re.escape(a)+r"(?!\w)",s) for a in alias): return k
    return None
def grades(text,level):
    g=GRADE.search(text)
    if not g:return []
    a,b=int(g[1]),int(g[2] or g[1]); lo,hi=BOUNDS[level]
    return list(range(a,b+1)) if lo<=a<=b<=hi else []
def clean_text(t):
    t=t.replace("\ufeff","").replace("\r\n","\n").replace("\r","\n").replace("\u00a0"," ")
    # PDF running page headers are often joined to the end of the preceding sentence.
    t=re.sub(r"(?i)Paket 50 soal SMP\s*/\s*MTs kelas [789]\s+\d{1,2}(?=\s|$)","",t)
    t=re.sub(r"(?mi)^[ \t]*(?:SMP\s*/\s*MTs KELAS [789](?:\s*·[^\n]+)?|Bahasa Arab MTs \d{1,2})[ \t]*$","",t)
    return t
def split_summary(text):
    for m in SUMMARY.finditer(text):
        tail=text[m.end():]
        pairs=KEYED.findall(tail)
        if len(pairs)>=3:
            keys={}; conflicts=set()
            for n,k in pairs:
                n=int(n);k=k.upper()
                if n in keys and keys[n]!=k:conflicts.add(n)
                keys[n]=k
            return text[:m.start()],keys,conflicts
    return text,{},set()
def option_count_ok(level,n): return 3<=n<=5 if level=="SD" else 4<=n<=5
def compact(s):return "\n".join(line.strip() for line in s.strip().splitlines() if line.strip())
def normalized_option(v):return normal(v).strip(" .")
def exact_value(s):
    # Pure numeric expressions only, no names/calls/eval. Indonesian decimal comma.
    s=s.strip().replace("−","-").replace("×","*").replace("÷","/").replace(":", "/");s=re.sub(r"(?<=\d)\s*[xX]\s*(?=\d)","*",s)
    s=re.sub(r"(?<=\d)\.(?=\d{3}(?:\D|$))","",s).replace(",",".")
    s=s.replace("^","**")
    if not re.fullmatch(r"[0-9+\-*/(). \t]+",s) or len(s)>100:return None
    import ast,operator
    ops={ast.Add:operator.add,ast.Sub:operator.sub,ast.Mult:operator.mul,ast.Div:operator.truediv}
    def walk(n):
        if isinstance(n,ast.Expression):return walk(n.body)
        if isinstance(n,ast.Constant) and type(n.value) in (int,float):return Fraction(str(n.value))
        if isinstance(n,ast.UnaryOp) and isinstance(n.op,(ast.UAdd,ast.USub)):return walk(n.operand)*(-1 if isinstance(n.op,ast.USub) else 1)
        if isinstance(n,ast.BinOp) and type(n.op) in ops:return ops[type(n.op)](walk(n.left),walk(n.right))
        if isinstance(n,ast.BinOp) and isinstance(n.op,ast.Pow):
            a,b=walk(n.left),walk(n.right)
            if b.denominator!=1 or abs(b)>12 or abs(a)>1000000:raise ValueError
            return a**int(b)
        raise ValueError
    try:return walk(ast.parse(s,mode="eval"))
    except (SyntaxError,ValueError,ZeroDivisionError,OverflowError):return None
def linear_review(question,opts,key):
    # Restricted systems of 2 or 3 linear equations with explicit integer coefficients.
    if re.search(r"(?i)\b(?:kecuali|tidak|bukan)\b",question) or not re.search(r"(?i)sistem persamaan|SPLTV",question):return None
    eqs=re.findall(r"(?<![a-z])((?:[+-]?\s*\d*\s*[xyz]\s*){1,3})=\s*(-?\d+)(?!\d)",question)
    variables=sorted(set(re.findall("[xyz]"," ".join(e[0] for e in eqs))))
    if len(variables) not in (2,3) or len(eqs)!=len(variables):return None
    matrix=[]
    for left,right in eqs:
        coeff={v:Fraction(0) for v in variables}
        terms=re.findall(r"([+-]?\d*)([xyz])",re.sub(r"\s+","",left))
        for n,v in terms:
            coeff[v]+=Fraction(n if n not in ("","+","-") else n+"1")
        matrix.append([coeff[v] for v in variables]+[Fraction(right)])
    size=len(variables)
    for i in range(size):
        pivot=next((j for j in range(i,size) if matrix[j][i]),None)
        if pivot is None:return None
        matrix[i],matrix[pivot]=matrix[pivot],matrix[i]
        factor=matrix[i][i]; matrix[i]=[x/factor for x in matrix[i]]
        for j in range(size):
            if j!=i:
                f=matrix[j][i];matrix[j]=[a-f*b for a,b in zip(matrix[j],matrix[i])]
    solved={v:matrix[i][-1] for i,v in enumerate(variables)}
    target=re.search(r"(?i)nilai (?:dari )?([xyz]) (?:yang |adalah)",question)
    if target and target[1].lower() not in solved:return None
    matches=[]
    for label,option in opts.items():
        if target:
            val=exact_value(option)
            if val is None:return None
            if val==solved[target[1].lower()]:matches.append(label)
        else:
            pairs=re.findall(r"([xyz])\s*=\s*(-?\d+(?:/\d+)?)",option)
            if len(pairs)==size:
                if {v:Fraction(n) for v,n in pairs}==solved:matches.append(label)
            else:
                coords=re.fullmatch(r"\{?\(\s*(-?\d+)\s*,\s*(-?\d+)(?:\s*,\s*(-?\d+))?\s*\)\}?",option)
                if not coords:return None
                values=[Fraction(v) for v in coords.groups() if v is not None]
                if len(values)==size and values==list(solved.values()):matches.append(label)
    return "verified" if matches==[key] else "math_key_mismatch_or_ambiguous"
def math_review(question,opts,key):
    """Independent check only when a narrow, unambiguous grammar is recognized."""
    m=re.fullmatch(r"(?is)(?:hasil (?:dari|operasi)|nilai dari)\s*([0-9+−\-×÷xX*^:()/.,\s]+)\s*(?:adalah|=)\s*[?.…]*",question.strip())
    if not m:
        linear=linear_review(question,opts,key)
        if linear:return linear
        # Verify coordinate candidates only for explicitly positive linear-inequality questions.
        if "kecuali" in question.lower() or "tidak" in question.lower():return None
        if not re.search(r"(?i)terletak (?:di dalam|pada) daerah penyelesaian|titik.*memenuhi",question):return None
        match=re.search(r"(?i)pertidaksamaan\s+([0-9xy+\-−. ]+)\s*(≤|≥|<=|>=|<|>)\s*([0-9+\-−. ]+)",question)
        if not match:return None
        left,op,right=match.groups(); target=exact_value(right)
        if target is None:return None
        import operator
        test={"≤":operator.le,"<=":operator.le,"≥":operator.ge,">=":operator.ge,"<":operator.lt,">":operator.gt}[op]
        matches=[]
        for label,option in opts.items():
            coord=re.fullmatch(r"\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)",option)
            if not coord:return None
            exp=left.replace("−","-")
            for var,val in zip("xy",coord.groups()):
                exp=re.sub(r"(?<=\d)"+var,"*"+var,exp)
                exp=exp.replace(var,"("+val+")")
            v=exact_value(exp)
            if v is None:return None
            if test(v,target):matches.append(label)
        return "verified" if matches==[key] else "math_key_mismatch_or_ambiguous"
    if re.search(r"[:÷]\s*\d+\s*/",m[1]):return None
    target=exact_value(m[1])
    if target is None:return None
    values={k:exact_value(v) for k,v in opts.items()}
    if any(v is None for v in values.values()):return None
    matches=[k for k,v in values.items() if v==target]
    return "verified" if matches==[key] else "math_key_mismatch_or_ambiguous"
def get_title_chapter(title,default):
    bits=re.split(r"\s+-\s+",title,maxsplit=2)
    return re.sub(r"\.docx$|\.pdf$","",bits[2],flags=re.I) if len(bits)==3 else default
def markers(body):
    starts={m.start():(int(m[1]),m.start(),m.end()) for m in NUM.finditer(body)}
    for m in SOAL_HEADER.finditer(body):starts[m.start()]=(int(m[1]),m.start(),m.end())
    return sorted(starts.values(),key=lambda x:x[1])
def parse_file(meta,record):
    raw=record.get("text","")
    if not raw:return [],{"read_error":record.get("error","missing"),"expected":None,"found":0}
    body,summary,conflicts=split_summary(clean_text(raw))
    if meta["level"]=="SD" and subject(meta["title"])=="Bahasa Inggris":
        legacy=extract_legacy_english(body)
        if legacy:
            recovered=[]
            for g,n,q,opts,key in legacy:
                h=english_digest(q,opts,key)
                ident=sha(meta["id"]+":"+str(n)+":grade:"+str(g))[:32]
                approved=REVIEWED.get(h)
                status="VERIFIED" if approved else "QUARANTINE"
                notes=["source_unlabeled_choices_recovered","academic_review:manual_exact_hash" if approved else "academic_review_pending"]
                data={"id":ident,"subject":"Bahasa Inggris","level":"SD","grade":g,"grades":[g],"chapter":"Bahasa Inggris","category":"Bahasa Inggris","difficulty":"Sedang","question":approved[1] or q if approved else q,"options":opts,"correct_answer":key,"explanation":approved[0] if approved else "","source_file_id":meta["id"],"source_title":meta["title"],"source_folder":meta["folder"],"source_number":n,"source_question":q,"validation_status":status,"validation_notes":notes}
                recovered.append({"id":ident,"status":status,"question":data,"reasons":[] if approved else [HELD.get(h,"manual_review_required")]})
            # Preserve the original placeholder's identity as an archival row.
            old=sha(meta["id"]+":unparsed-file")[:32]
            recovered.append({"id":old,"status":"QUARANTINE","reasons":["superseded_by_reextraction"],"question":{"id":old,"level":"SD","subject":"Bahasa Inggris","grades":[],"source_file_id":meta["id"],"source_title":meta["title"],"source_folder":meta["folder"],"source_number":0,"validation_status":"QUARANTINE"}})
            return recovered,{"expected":30,"found":30,"source_hash":sha(raw),"unparsed":0,"missing_pages":record.get("missing"),"key_list_count":30}

    ref=REF.search(body)
    if ref:body=body[:ref.start()]
    expected_match=re.search(r"(?i)(?:paket|jumlah soal\s*:?)\s*(\d{1,3})\s*soal",body)
    expected=int(expected_match[1]) if expected_match else (50 if "Paket 50 Soal" in meta["title"] else None)
    ms=markers(body)
    unnumbered=not ms
    if unnumbered:
        # Some grade 4 legacy tables omit numbering. A new A-option starts a block.
        # Keep the last complete stem line, and send context-dependent items to review.
        for i,o in enumerate((m for m in OPT.finditer(body) if m[1].upper()=="A"),1):
            prior=body[:o.start()].rstrip()
            start=prior.rfind("\n")+1
            if start>=0 and prior[start:].strip():
                ms.append((i,start,start))
    # Repeated numbering may be intentional in legacy docs. Split by actual markers.
    # A numbered line inside a question with no options is retained as part of its preceding block.
    groups=[]
    for i,(n,start,end) in enumerate(ms):
        stop=ms[i+1][1] if i+1<len(ms) else len(body)
        chunk=body[end:stop]
        if not OPT.search(chunk):
            if groups and not KEY.search(groups[-1][3]):
                old=groups[-1];groups[-1]=(*old[:3],old[3]+body[start:stop])
            continue
        groups.append((n,start,end,chunk))
    out=[]; found=[]; seen_num=Counter()
    base_subject=subject(meta["title"])
    base_grades=grades(meta["folder"],meta["level"]) or grades(meta["title"],meta["level"])
    chapter=get_title_chapter(meta["title"],base_subject or "Materi umum")
    for n,start,end,chunk in groups:
        seen_num[n]+=1; found.append(n); errors=[]; notes=[]
        # For mixed subject packets use a standalone heading from preceding lines.
        subj=base_subject
        if not subj:
            for line in reversed(body[:start].splitlines()):
                if len(line.strip())<=40 and normal(line).strip(":") in {normal(a) for aa in ALIASES.values() for a in aa}:
                    subj=subject(line);break
        grade=base_grades[:]
        if not grade:
            # Legacy folders are not a grade. Only infer from an explicit class heading.
            for line in reversed(body[:start].splitlines()):
                if len(line)<=180 and re.search(r"(?i)kelas\s+\d",line):
                    candidate=grades(line,meta["level"])
                    if candidate and len(candidate)==1 and re.search(r"(?i)(?:soal|ujian|kelas)",line):grade=candidate;break
        if not subj:errors.append("unknown_subject")
        if not grade:errors.append("unknown_grade")
        k=KEY.search(chunk); choice_text=chunk[:k.start()] if k else chunk
        opts_matches=list(OPT.finditer(choice_text))
        q=compact(choice_text[:opts_matches[0].start()]) if opts_matches else ""
        q=re.sub(r"(?i)^soal\s*:\s*","",q).strip()
        if not q or len(q)<8:errors.append("missing_or_short_question")
        if unnumbered:
            notes.append("unnumbered_source")
            if re.search(r"(?i)teks (tersebut|di atas|berikut)|bacaan (tersebut|di atas|berikut)|kalimat (di atas|tersebut)",q):
                errors.append("passage_context_unverified")
        opts={}
        for j,o in enumerate(opts_matches):
            label=o[1].upper();v=compact(choice_text[o.end():opts_matches[j+1].start() if j+1<len(opts_matches) else len(choice_text)])
            if label in opts:errors.append("duplicate_option_label")
            opts[label]=v
        # A key in a final answer list is acceptable, but never guessed.
        key=k[1].upper() if k else summary.get(n)
        if n in conflicts or (k and n in summary and key!=summary[n]):errors.append("conflicting_keys")
        if not key or key not in opts:errors.append("missing_or_invalid_key")
        if not option_count_ok(meta["level"],len(opts)) or list(opts)!=list("ABCDE"[:len(opts)]):errors.append("invalid_option_labels_or_count")
        if any(not v.strip() for v in opts.values()):errors.append("empty_option")
        if len({normalized_option(v) for v in opts.values()})!=len(opts):errors.append("duplicate_option_text")
        expl=""
        if k:
            rest=chunk[k.end():]
            # A key may repeat option text, or include the rationale after it.
            e=EXPL.search(rest)
            if e:expl=compact(rest[e.end():])
            else:
                inline=rest.split("\n",1)[0].strip()
                if inline and normalized_option(inline)!=normalized_option(opts.get(key,"")):
                    expl=compact(rest)
        if not expl:notes.append("no_explanation_in_source")
        if re.search(r"(?i)(lihat|perhatikan|berdasarkan)\s+(gambar|diagram|grafik|ilustrasi)\s*(di\s+(bawah|atas)|berikut)?",q):
            notes.append("visual_context_check")
            # Plain text cannot establish that required diagrams survived extraction.
            errors.append("visual_context_unverified")
        if meta["mime"]=="application/pdf" and subj=="Bahasa Arab":
            errors.append("arabic_pdf_layout_review") # observed reversed glyph order
        if record.get("missing"):notes.append("pdf_pages_without_text")
        # Academic validation is attempted for all recognizable mathematics, even
        # if the row has unresolved metadata. Structural failures still block release.
        independent=independent_review(q,opts,key) if subj=="Matematika" and key and opts else None
        semantic=math_review(q,opts,key) if subj=="Matematika" and key and not errors else None
        if independent:
            decision,rule,matches=independent
            notes.append("academic_rule:"+rule)
            if decision!="verified":errors.append(decision)
            elif not errors and semantic is None:semantic=decision
        if semantic and semantic!="verified":errors.append(semantic)
        if semantic=="verified" and not independent:notes.append("academic_rule:original_exact_math")
        if semantic is None and not independent:notes.append("academic_review_pending")
        if re.search(r"(?i)\b(?:teks|bacaan|paragraf|dialog|tabel|gambar|grafik|diagram|percakapan|kalimat)\s+(?:tersebut|di atas|di samping)\b",q) and not re.search(r"[\n:]",q):
            errors.append("possible_missing_context")
        if subj=="Matematika" and re.search(r"(?i)∫ dari .+? sampai\s*/\d",q):errors.append("missing_math_symbol")
        # Known problems independently confirmed on the observed SMA sample; never silently correct.
        if meta["title"].startswith("Matematika - SMA Kelas 10 - Sistem Persamaan dan Pertidaksamaan Linear") and n in (7,48,50):
            errors.append("independent_math_check_failed")
        original_key=key
        original_expl=expl
        correction=CORRECTIONS.get(content_hash(q,opts,key)) if subj=="Matematika" and set(errors)=={"math_key_mismatch_or_ambiguous"} else None
        if correction:
            fixed_key,fixed_expl=correction
            checked=independent_review(q,opts,fixed_key) or (math_review(q,opts,fixed_key),None,None)
            if fixed_key in opts and checked[0]=="verified":
                key,expl=fixed_key,fixed_expl
                errors=[];semantic="verified"
                notes.append("academic_review:corrected_source_key_exact_hash")
        # Exact item-level independent review. Neither a source key nor an
        # unrecognized/changed stem is sufficient to approve a question.
        review_id=(meta["id"],n,content_hash(q,opts,original_key))
        manual=MANUAL_REVIEWED.get(review_id)
        if set(errors)=={"possible_missing_context"}:
            manual=CONTEXT_REVIEWED.get(review_id) or manual
            if review_id in CONTEXT_REVIEWED:
                errors=[]
                notes.append("academic_review:self_contained_context_confirmed")
        if manual:
            answer,rationale=manual
            if answer is None:
                errors.append("academic_manual_revision_required")
                notes.append("academic_review:held:"+rationale)
                semantic=None
            elif not errors and answer in opts:
                key,expl=answer,rationale
                semantic="verified"
                notes=[note for note in notes if note!="academic_review_pending"]
                notes.append("academic_review:manual_exact_hash_v3")
        status="QUARANTINE" if errors else "VERIFIED" if semantic=="verified" else "STRUCTURE_VALID"
        ident=sha(meta["id"]+":"+str(n)+":"+str(seen_num[n]))[:32]
        data={"id":ident,"subject":subj,"level":meta["level"],"grade":grade[0] if grade else None,"grades":grade,
              "chapter":chapter if base_subject else subj or "Materi umum","category":subj,"difficulty":"Sedang",
              "question":q,"options":opts,"correct_answer":key,"explanation":expl,
              "source_file_id":meta["id"],"source_title":meta["title"],"source_folder":meta["folder"],"source_number":n,
              "validation_status":status,"validation_notes":sorted(set(notes))}
        if key!=original_key:
            data["source_correct_answer"]=original_key
        if key!=original_key or expl!=original_expl:
            data["source_explanation"]=original_expl
        if apply_classification_correction(data)=="review_required":
            status=data["validation_status"]="QUARANTINE"
            errors.append("classification_review_required")
        out.append({"id":ident,"status":status,"reasons":sorted(set(errors)),"question":data})
    if expected:
        missing=sorted(set(range(1,expected+1))-set(found))
        for n in missing:
            ident=sha(meta["id"]+":"+str(n)+":missing")[:32]
            out.append({"id":ident,"status":"QUARANTINE","reasons":["question_not_extracted"],"question":{
                "id":ident,"subject":base_subject,"level":meta["level"],"grades":base_grades,"grade":base_grades[0] if base_grades else None,
                "source_file_id":meta["id"],"source_title":meta["title"],"source_folder":meta["folder"],"source_number":n,
                "validation_status":"QUARANTINE"}})
    if not out:
        ident=sha(meta["id"]+":unparsed-file")[:32]
        out.append({"id":ident,"status":"QUARANTINE","reasons":["unparsed_document"],"question":{"id":ident,
                    "level":meta["level"],"subject":base_subject,"grades":base_grades,
                    "source_file_id":meta["id"],"source_title":meta["title"],"source_folder":meta["folder"],
                    "source_number":0,"validation_status":"QUARANTINE"}})
    return out,{"expected":expected,"found":len(groups),"source_hash":sha(raw),"unparsed":max(0,(expected or len(groups))-len(set(found))),"missing_pages":record.get("missing"),"key_list_count":len(summary)}
def fingerprint(q):
    return sha("|".join([q["level"],q["subject"] or "",normal(q["question"]),*sorted(normal(v) for v in q["options"].values())]))
def deduplicate(rows):
    groups=defaultdict(list)
    for r in rows:
        if r["status"]!="QUARANTINE":
            groups[fingerprint(r["question"])].append(r)
    for group in groups.values():
        if len(group)==1:continue
        correct={normal(r["question"]["options"][r["question"]["correct_answer"]]) for r in group}
        if len(correct)>1:
            for r in group:r["status"]="QUARANTINE";r["reasons"].append("duplicate_conflicting_answer");r["question"]["validation_status"]=r["status"]
            continue
        # All same stem/options/answer: retain distinct grade coverage in one canonical row.
        group.sort(key=lambda r:(r["status"]!="VERIFIED",not bool(r["question"].get("explanation")),r["id"]))
        first=group[0];first["question"]["grades"]=sorted({g for r in group for g in r["question"]["grades"]});first["question"]["grade"]=first["question"]["grades"][0]
        for r in group[1:]:
            r["status"]="DUPLICATE";r["reasons"].append("duplicate_of:"+first["id"]);r["question"]["validation_status"]=r["status"]
def run(input_dir,output_dir):
    manifest=json.loads((input_dir/"manifest.json").read_text());out=[];files=[]
    for meta in manifest:
        path=input_dir/"texts"/(meta["id"]+".json")
        rec=json.loads(path.read_text()) if path.exists() else {"error":"file_not_downloaded"}
        rows,audit=parse_file(meta,rec);out+=rows;files.append({**meta,**audit})
    deduplicate(out)
    counts=Counter(r["status"] for r in out); by_level=defaultdict(Counter)
    for r in out:by_level[r["question"]["level"]][r["status"]]+=1
    reason=Counter(e.split(":")[0] for r in out for e in r["reasons"])
    now=datetime.now(timezone.utc).isoformat()
    # Content review is deliberately not conflated with structural validation.
    ready=[r["question"] for r in out if r["status"]=="VERIFIED"]
    structure=[r["question"] for r in out if r["status"] in ("STRUCTURE_VALID","VERIFIED")]
    report={"created_at":now,"documents":len(manifest),"readable_documents":sum("source_hash" in f for f in files),
            "documents_without_extracted_questions":sum(f.get("found",0)==0 for f in files),"counts":dict(counts),
            "by_level":{k:dict(v) for k,v in by_level.items()},"reasons":dict(reason),"files":files,
            "publishable":len(ready),"structure_valid_including_verified":len(structure)}
    output_dir.mkdir(parents=True,exist_ok=True)
    dump=lambda filename,obj:(output_dir/filename).write_text(json.dumps(obj,ensure_ascii=False,indent=2))
    dump("audit.json",report);dump("review-queue.json",[r for r in out if r["status"]!="VERIFIED"])
    dump("bank_soal_verified.json",{"updated_at":now,"total":len(ready),"questions":[{k:v for k,v in q.items() if not k.startswith("source_")} for q in ready]})
    dump("bank_soal_structure_valid.json",{"updated_at":now,"total":len(structure),"questions":structure})
    # One CSV row per candidate (including quarantines) with JSON payload for private staging.
    with (output_dir/"dataset_import.csv").open("w",newline="",encoding="utf-8") as fh:
        writer=csv.writer(fh);writer.writerow(["id","status","source_file_id","source_number","payload","reasons"])
        for r in out:writer.writerow([r["id"],r["status"],r["question"]["source_file_id"],r["question"]["source_number"],json.dumps(r["question"],ensure_ascii=False,separators=(",",":")),json.dumps(r["reasons"],ensure_ascii=False,separators=(",",":"))])
    print(json.dumps({k:v for k,v in report.items() if k!="files"},ensure_ascii=False,indent=2))
if __name__=="__main__":
    ap=argparse.ArgumentParser();ap.add_argument("--input",type=Path,required=True);ap.add_argument("--output",type=Path,required=True);args=ap.parse_args();run(args.input,args.output)
