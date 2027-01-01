#!/usr/bin/env python3
"""Stream a private Storage snapshot + SHA-256 manifest; verify offline without extracting."""
import argparse
import hashlib
import io
import json
import os
import re
import sys
import tarfile
import urllib.parse
import urllib.request
from pathlib import Path, PurePosixPath

MAX_OBJECT = 50 * 1024 * 1024
MANIFEST = "manifest.json"

def safe_key(key):
    p = PurePosixPath(key)
    if not key or p.is_absolute() or any(c in ("", ".", "..") for c in key.split("/")) or "\\" in key or any(ord(c) < 32 for c in key):
        raise ValueError("Unsafe storage key")
    return key

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError("Storage redirect blocked")

class Cloud:
    def __init__(self):
        self.url = os.environ["SOALKU_BACKUP_STORAGE_URL"].rstrip("/")
        self.bucket = os.environ["SOALKU_BACKUP_STORAGE_BUCKET"]
        key = os.environ["SOALKU_BACKUP_STORAGE_KEY"]
        if not re.fullmatch(r"https://[a-z0-9]+\.supabase\.co", self.url) or not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,62}", self.bucket):
            raise ValueError("Invalid hosted Storage address")
        if not key:
            raise ValueError("Storage key required")
        self.headers = {"apikey": key}
        if not key.startswith("sb_secret_"):
            self.headers["Authorization"] = "Bearer " + key
        self.opener = urllib.request.build_opener(NoRedirect())
    def read(self, path, body=None, limit=MAX_OBJECT):
        headers = dict(self.headers)
        if body is not None:
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(self.url + "/storage/v1/" + path, data=body, headers=headers)
        with self.opener.open(req, timeout=30) as response:
            data = response.read(limit+1)
        if len(data)>limit:
            raise ValueError("Object exceeds backup bound")
        return data
    def objects(self):
        bucket = json.loads(self.read("bucket/"+self.bucket,limit=1024*1024))
        if bucket.get("id")!=self.bucket or bucket.get("public") is not False:
            raise ValueError("Storage bucket must be private")
        folders = [""]
        seen = set()
        while folders:
            prefix = folders.pop()
            offset = 0
            while True:
                body = json.dumps({"prefix":prefix,"limit":100,"offset":offset,"sortBy":{"column":"name","order":"asc"}}).encode()
                entries = json.loads(self.read("object/list/" + self.bucket, body, 4*1024*1024))
                if not isinstance(entries,list) or len(entries)>100:
                    raise ValueError("Unexpected listing")
                for item in entries:
                    key = safe_key(prefix+"/"+item["name"] if prefix else item["name"])
                    if key in seen:
                        raise ValueError("Duplicate listing; quiesce writers")
                    seen.add(key)
                    if item.get("id") is None:
                        folders.append(key)
                    else:
                        data = self.read("object/authenticated/" + self.bucket + "/" + urllib.parse.quote(key,safe="/"))
                        yield key, data
                if len(entries)<100:
                    break
                offset += len(entries)

def local_objects(root):
    for path in sorted(root.rglob("*")):
        if path.is_symlink():
            raise ValueError("Symlink not allowed")
        if path.is_file():
            if path.stat().st_size>MAX_OBJECT:
                raise ValueError("Object exceeds backup bound")
            yield safe_key(path.relative_to(root).as_posix()),path.read_bytes()

def add(archive, name, data):
    info = tarfile.TarInfo(name)
    info.mode = 0o600
    info.size = len(data)
    archive.addfile(info, io.BytesIO(data))

def snapshot(objects, target):
    manifest = {}
    with tarfile.open(fileobj=target,mode="w|") as archive:
        for key,data in objects:
            safe_key(key)
            if key in manifest:
                raise ValueError("Duplicate object")
            manifest[key] = {"size":len(data),"sha256":hashlib.sha256(data).hexdigest()}
            add(archive,"objects/"+key,data)
        add(archive,MANIFEST,json.dumps({"version":1,"objects":manifest},sort_keys=True).encode())

def verify(source):
    observed = {}
    manifest = None
    with tarfile.open(fileobj=source,mode="r|*") as archive:
        for entry in archive:
            if not entry.isfile() or entry.size>MAX_OBJECT or manifest is not None:
                raise ValueError("Unexpected archive member")
            data = archive.extractfile(entry).read()
            if entry.name == MANIFEST:
                manifest = json.loads(data)
            else:
                if not entry.name.startswith("objects/"):
                    raise ValueError("Unexpected object name")
                key = safe_key(entry.name[len("objects/"):])
                if key in observed:
                    raise ValueError("Duplicate object")
                observed[key]={"size":len(data),"sha256":hashlib.sha256(data).hexdigest()}
    if manifest != {"version":1,"objects":observed}:
        raise ValueError("Manifest mismatch")
    print(f"Verified {len(observed)} objects",file=sys.stderr)

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    group=parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--cloud",action="store_true")
    group.add_argument("--local",type=Path)
    group.add_argument("--verify",action="store_true")
    args=parser.parse_args()
    try:
        if args.verify: verify(sys.stdin.buffer)
        elif args.local: snapshot(local_objects(args.local),sys.stdout.buffer)
        else: snapshot(Cloud().objects(),sys.stdout.buffer)
    except Exception as error:
        # HTTP errors may contain sensitive path metadata; don't print transport details.
        print("Storage backup failed: "+type(error).__name__,file=sys.stderr)
        sys.exit(1)
