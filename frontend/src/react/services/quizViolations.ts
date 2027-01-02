type Attempt = { ownerId: string; syncId: string };

const keyFor = ({ownerId,syncId}:Attempt) => `soalku_cbt_violations:${ownerId}:${syncId}`;
const memory = new Map<string, number>();
const bounded = (value:number) => Number.isInteger(value) ? Math.min(3,Math.max(0,value)) : 0;

// Local outbox for interrupted requests; the server's persisted count is authoritative.
export function violationCount(attempt:Attempt, serverCount=0):number {
  const key=keyFor(attempt);
  let stored=0;
  try { stored=bounded(Number(localStorage.getItem(key))); } catch { /* in-memory fallback */ }
  return Math.max(bounded(serverCount),stored,memory.get(key)??0);
}

export function rememberViolation(attempt:Attempt, count:number):number {
  const key=keyFor(attempt);
  const next=violationCount(attempt,count);
  memory.set(key,next);
  try { localStorage.setItem(key,String(next)); } catch { /* server and memory still retain the count */ }
  return next;
}

export function clearViolations(attempt:Attempt):void {
  const key=keyFor(attempt);
  memory.delete(key);
  try { localStorage.removeItem(key); } catch { /* best effort */ }
}
