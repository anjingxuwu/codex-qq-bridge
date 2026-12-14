const hidden = '[已隐藏]';
const graphemes = new Intl.Segmenter('zh-CN',{granularity:'grapheme'});

// Keep field names and formatting. Cover JSON, .env, query parameters,
// --option value, fenced examples and Markdown such as **AppSecret**value.
const names = String.raw`(?<![a-z0-9])(?:[a-z0-9]{1,30}[_-]){0,4}(?:api[ _-]?key|app[ _-]?(?:secret|id)|client[ _-]?secret|secret(?:[ _-]?(?:access[ _-]?)?key)?|(?:access|refresh|id|auth|bot|session|security|bearer)?[ _-]?token|passwd|password|pwd|passphrase|session[ _-]?id|cookie|sig(?:nature)?|口令|密码|密钥|访问令牌)`;
const value = String.raw`(?:\[已隐藏\]|"(?:\\[^\r\n]|[^"\\\r\n])*"|'(?:\\[^\r\n]|[^'\\\r\n])*'|\x60[^\x60\r\n]*\x60|[^\s<>&,;，。；！？"'*\x60\]}]+)`;
const field = new RegExp(
  String.raw`((?:`+names+String.raw`(?:["'\x60]|\*{1,2})?[ \t]*(?:[:：=]|是|为)[ \t]*(?:\*{1,2})?|(?:\*\*`+names+String.raw`\*\*|--`+names+String.raw`\b=?)[ \t]*)[ \t]*(?:\r?\n[ \t]*)?)(`+value+')',
  'gi'
);
const cookie = /((?<![\w-])(?:set-)?cookie[ \t]*[:：=][ \t]*)(?![ "'\x60\t])[^\r\n"'\x60]+/gi;
const maskField = (match,prefix,raw) => {
  if(/^(?:process\.env\.[A-Z0-9_]+|\$env:[A-Z0-9_]+|os\.getenv\()$/i.test(raw))return match;
  const quote=/^["'\x60]/.test(raw)?raw[0]:'';
  return prefix+quote+hidden+quote;
};
const prefixed = /\b(?:sk-(?:proj-|svcacct-)?[a-z0-9_-]{12,}|[sr]k_(?:live|test)_[a-z0-9_]{10,}|gh[pousr]_[a-z0-9_]{12,}|github_pat_[a-z0-9_]{12,}|glpat-[a-z0-9_-]{12,}|xox[baprs]-[a-z0-9-]{12,}|npm_[a-z0-9]{18,}|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[\w-]{30,}|eyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]{4,})/gi;
const keyBlock = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----|$)/gi;

export function sanitize(text) {
  if(typeof text!=='string')return '';
  return text
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'')
    .replace(keyBlock,hidden)
    .replace(/([a-z][\w+.-]{0,30}:\/\/)[^/\s?#@]+@/gi,'$1'+hidden+'@')
    .replace(/([?&]key=)[^&#\s"'<>]+/gi,'$1'+hidden)
    .replace(/(?:[a-z]:[\\/]+|\/mnt\/[a-z]\/)users[\\/]+(?:[^\\/\r\n"'<>:|?*\x60]+(?=[\\/])|[^\s\\/"'<>:|?*\x60，。；]+)/gi,'%USERPROFILE%')
    .replace(cookie,'$1'+hidden)
    .replace(/(\b(?:proxy-)?authorization["']?[ \t]*[:=：][ \t]*["']?(?:(?:Bearer|Basic|Token|QQBot)[ \t]+)?)[^\s"',;\x60}]+/gi,'$1'+hidden)
    .replace(/\b(Bearer[ \t]+)[a-z0-9_.+~/-]+=*/gi,'$1'+hidden)
    .replace(/\b((?:Basic|QQBot)[ \t]+)[a-z0-9_.+~/-]{24,}=*/gi,'$1'+hidden)
    .replace(field,maskField)
    .replace(prefixed,hidden);
}

// Work in UTF-16 units, matching Node's .length check in the bridge.
// Concatenating all pieces gives the exact input. Numbering is up to the sender.
export function splitText(text,limit=1450) {
  if(!Number.isSafeInteger(limit)||limit<1)throw new RangeError('Invalid chunk length');
  if(!text)return [];
  if(text.length<=limit)return [text];
  const pieces=[];
  let start=0, lineEnd=0;
  for (const {segment,index} of graphemes.segment(text)) {
    if(segment.length>limit){
      // A pathological run of combining marks can itself exceed the
      // transport limit. Keep all code points even in this case.
      if(start<index)pieces.push(text.slice(start,index));
      start=index;
      let cursor=index;
      for(const codepoint of segment){
        if(codepoint.length>limit)throw new RangeError('Cannot split a UTF-16 surrogate pair');
        if(cursor+codepoint.length-start>limit){
          pieces.push(text.slice(start,cursor));
          start=cursor;
        }
        cursor+=codepoint.length;
      }
      continue;
    }
    if(index+segment.length-start>limit){
      const end=lineEnd-start>=limit/2 && index+segment.length-lineEnd<=limit?lineEnd:index;
      pieces.push(text.slice(start,end));
      start=end;
    }
    if(segment.endsWith('\n')||segment==='\r')lineEnd=index+segment.length;
  }
  if(start<text.length)pieces.push(text.slice(start));
  return pieces;
}
