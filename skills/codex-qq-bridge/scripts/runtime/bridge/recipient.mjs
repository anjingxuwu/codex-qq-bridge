import { createHash } from 'node:crypto';

// Keys in DSH SessionManager are qqbot:<appId>:<scope>:<peerId>.
// Never infer a recipient from the latest chat or an old app's allow list.
export function resolveRecipient(config,sessions,pin) {
  const id=config?.appId, mode=config?.access?.c2cMode;
  if(typeof id!=='string'||!/^\d+$/.test(id)||!['open','allowlist'].includes(mode))return null;
  if(!sessions||typeof sessions!=='object'||Array.isArray(sessions))return null;
  const prefix='qqbot:'+id+':c2c:';
  for(const key of Object.keys(sessions)){
    if(!key.startsWith(prefix))continue;
    const peer=key.slice(prefix.length);
    if(!/^[A-Za-z0-9_-]{8,128}$/.test(peer))continue;
    const hash=createHash('sha256').update(JSON.stringify([id,peer])).digest('hex');
    if(hash!==pin)continue;
    const allow=config.access.c2cAllow;
    if(mode==='allowlist'&&(!Array.isArray(allow)||!allow.includes(peer)))return null;
    return peer;
  }
  return null;
}
