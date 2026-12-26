#!/usr/bin/env python3
"""Read-only Drive delta -> private Supabase revision inbox.

No public Storage or production dataset mutations. Reviewed promotion is
separate and explicit. A failed/partial listing is never treated as deletion.
"""
from __future__ import annotations
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import sys
import xml.etree.ElementTree as ET
import zipfile

from import_dataset import parse_file
ROOT="1GBVbpgRJv7K2IA_Yk0wJE1P1O3XkkfcL"
FOLDER="application/vnd.google-apps.folder"
DOC="application/vnd.google-apps.document"
DOCX="application/vnd.openxmlformats-officedocument.wordprocessingml.document"
PDF="application/pdf"
NS="{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
MAX_SIZE=30*1024*1024

def revision(meta):
    # Include moves and renames, which can change subject/grade classification.
    return hashlib.sha256(json.dumps([meta["id"],meta["modified"],meta["version"],meta["title"],meta["folder"],meta["mime"]],ensure_ascii=False,separators=(",",":")).encode()).hexdigest()

def scan(drive,root=ROOT):
    visited=set(); out={}
    def walk(parent,path):
        if parent in visited:raise RuntimeError("Folder cycle or ambiguous duplicate")
        visited.add(parent); token=None; pages=set()
        while True:
            reply=drive.files().list(q=f"'{parent}' in parents and trashed = false",fields="nextPageToken,incompleteSearch,files(id,name,mimeType,modifiedTime,version,size)",pageSize=1000,pageToken=token,supportsAllDrives=True,includeItemsFromAllDrives=True).execute()
            if reply.get("incompleteSearch"):raise RuntimeError("Incomplete Drive search")
            for item in reply.get("files",[]):
                if item["mimeType"]==FOLDER:walk(item["id"],path+[item["name"]]);continue
                if item["id"] in out:raise RuntimeError("Duplicate source ID")
                level=path[0].upper() if path else "UNKNOWN"
                out[item["id"]]={"id":item["id"],"title":item["name"],"folder":"/".join(path[1:]),"level":level,"mime":item["mimeType"],"modified":item.get("modifiedTime",""),"version":str(item.get("version","")),"size":int(item.get("size",0))}
            token=reply.get("nextPageToken")
            if not token:break
            if token in pages:raise RuntimeError("Repeating Drive page")
            pages.add(token)
    walk(root,[])
    if not out:raise RuntimeError("Empty Drive snapshot; refusing sync")
    return out

def docx_text(data):
    with zipfile.ZipFile(io.BytesIO(data)) as f:
        if sum(x.file_size for x in f.infolist())>MAX_SIZE*5:raise ValueError("oversized_docx")
        raw=f.read("word/document.xml")
        tree=ET.fromstring(raw)
        paragraphs=[]
        for p in tree.iter(NS+"p"):
            paragraphs.append("".join(n.text or "" for n in p.iter(NS+"t")))
        # Preserve review flags; plain text cannot represent embedded media.
        embedded=any(x.startswith("word/media/") for x in f.namelist()) or any(x.tag==NS+"drawing" for x in tree.iter())
        return {"text":"\n".join(paragraphs),"embedded_media":embedded}

def extract(drive,meta):
    if meta["size"]>MAX_SIZE:return {"error":"file_too_large"}
    typ=meta["mime"]
    if typ==DOC:
        raw=drive.files().export(fileId=meta["id"],mimeType="text/plain").execute()
        return {"text":raw.decode("utf-8-sig")}
    if typ not in (DOCX,PDF):return {"error":"unsupported_mime"}
    raw=drive.files().get_media(fileId=meta["id"],supportsAllDrives=True).execute()
    if len(raw)>MAX_SIZE:return {"error":"file_too_large"}
    if typ==DOCX:return docx_text(raw)
    import pymupdf
    with pymupdf.open(stream=raw,filetype="pdf") as pdf:
        pages=[p.get_text(sort=True) for p in pdf]
        missing=[i+1 for i,p in enumerate(pages) if not p.strip()]
        return {"text":"\n".join(pages),"missing":missing,"embedded_media":any(p.get_images() for p in pdf)}

def stage_candidates(meta,rec):
    if meta["level"] not in ("SD","SMP","SMA"):
        return [],{"error":"unknown_level","found":0}
    rows,audit=parse_file(meta,rec)
    for row in rows:
        q=row["question"]
        # Do not auto-publish a new extraction, even with a mathematical match.
        # The evidence is kept, but source rendering/context may differ.
        q["candidate_validation_status"]=row["status"]
        q["validation_status"]="QUARANTINE"
        row["status"]="QUARANTINE"
        row["reasons"]=sorted(set(row["reasons"]+["scheduled_revision_requires_review"]+(
            ["embedded_media_review"] if rec.get("embedded_media") else [])))
    return rows,audit

def sync(drive,conn,dry_run=False):
    from psycopg.types.json import Jsonb
    seen=scan(drive)
    with conn.cursor() as c:
        c.execute("SELECT source_file_id,revision,state FROM soalku.dataset_sync_file")
        old={x[0]:(x[1],x[2]) for x in c.fetchall()}
    changed=[m for m in seen.values() if old.get(m["id"])!=(revision(m),"PRESENT")]
    missing=[i for i,(_,state) in old.items() if i not in seen and state!="MISSING"]
    # Explicitly refuse unexpected mass changes / empty listing. Require manual
    # approval for major catalog shrink; normal single-file deletion is logged.
    if old and len(missing)>max(5,len(old)//5):raise RuntimeError("Unexpected Drive catalog shrink; refusing to mark missing")
    print(json.dumps({"files":len(seen),"changed":len(changed),"missing":len(missing),"dry_run":dry_run}))
    if dry_run:return
    staged=0
    for meta in changed:
        rec=extract(drive,meta) # transport errors fail run; no silent skipped files
        rows,audit=stage_candidates(meta,rec)
        rev=revision(meta)
        with conn.transaction():
            with conn.cursor() as c:
                c.execute("""INSERT INTO soalku.dataset_sync_inbox(source_file_id,revision,metadata,extraction_audit,candidates)
                    VALUES (%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING""",(meta["id"],rev,Jsonb(meta),Jsonb(audit),Jsonb(rows)))
                c.execute("""INSERT INTO soalku.dataset_sync_file(source_file_id,revision,metadata,state)
                    VALUES (%s,%s,%s,'PRESENT') ON CONFLICT(source_file_id) DO UPDATE SET revision=excluded.revision,metadata=excluded.metadata,state='PRESENT',scanned_at=now()""",(meta["id"],rev,Jsonb(meta)))
        staged+=len(rows)
    with conn.transaction():
        with conn.cursor() as c:
            for i in missing:
                c.execute("UPDATE soalku.dataset_sync_file SET state='MISSING',scanned_at=now() WHERE source_file_id=%s",(i,))
    print(json.dumps({"changed_files":len(changed),"staged_candidates":staged,"marked_missing":len(missing)}))

def main():
    p=argparse.ArgumentParser();p.add_argument("--dry-run",action="store_true");a=p.parse_args()
    from google.oauth2 import service_account
    from googleapiclient.discovery import build
    import psycopg
    credentials=json.loads(os.environ["GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON"])
    dsn=os.environ["SOALKU_DATASET_DB_URL"]
    creds=service_account.Credentials.from_service_account_info(credentials,scopes=["https://www.googleapis.com/auth/drive.readonly"])
    drive=build("drive","v3",credentials=creds,cache_discovery=False)
    # Autocommit prevents a long-lived transaction during the remote download.
    with psycopg.connect(dsn,autocommit=True,connect_timeout=20,sslmode="require") as conn:
        sync(drive,conn,a.dry_run)

if __name__=="__main__":
    try:main()
    except Exception as e:
        # Do not print DSNs, credentials, source text or provider response bodies.
        print("Dataset sync failed:",type(e).__name__,file=sys.stderr)
        sys.exit(1)
