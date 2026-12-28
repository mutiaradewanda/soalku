type Options={fetcher?:typeof fetch;sleep?:(ms:number)=>Promise<void>;now?:()=>number};

/** Warm the sleeping backend with a safe read-only probe, never replay authentication mutations. */
export function createBackendReadiness({
  fetcher=(url,init)=>fetch(url,init),
  sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),
  now=Date.now
}:Options={}):()=>Promise<void>{
  let pending:Promise<void>|null=null;
  let lastReady=-Infinity;
  const readyMessage="Server SoalKu belum siap atau tidak dapat dihubungi. Coba masuk kembali beberapa saat lagi.";
  return ()=>{
    if(pending)return pending;
    if(now()-lastReady<20000)return Promise.resolve();
    pending=(async()=>{
      for(let attempt=0;attempt<2;attempt++){
        let response:Response|undefined;
        try{
          response=await fetcher("/api/auth/me",{method:"GET",credentials:"omit",cache:"no-store",signal:AbortSignal.timeout(55000)});
        }catch{/* Network failure is retryable for this read-only probe. */}
        if(response?.status===401&&response.headers.get("content-type")?.includes("application/json")){
          const payload=await response.json().catch(()=>null);
          if(payload?.code==="UNAUTHORIZED"){lastReady=now();return;}
        }
        if(response&&response.status<500)throw new Error(readyMessage);
        if(attempt===0)await sleep(1000);
      }
      throw new Error(readyMessage);
    })().finally(()=>{pending=null;});
    return pending;
  };
}
