import { win32 as path } from 'node:path';

const dateTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium', hourCycle: 'h23',
});
const privateName = /api[-_. ]?key|app[-_. ]?secret|password|passwd|secret|token|credential|bearer|private[-_. ]?key|密钥|密码|凭据|口令|(?:^|[^a-z0-9])(?:sk[-_]|gh[pousr]_|github_pat_|xox[baprs]-|AKIA)|[a-z0-9_-]{30,}|\d{8,}/i;

export function location(cwd) {
  const raw = typeof cwd === 'string' ? cwd.replace(/^\\\\\?\\/, '').replaceAll('/', '\\') : '';
  if (!/^[a-z]:\\/i.test(raw)) return ['未知项目', '未提供或已隐藏'];
  const dir = path.normalize(raw).replace(/^[a-z]:\\Users\\[^\\]+/i, '%USERPROFILE%');
  let hide = false;
  const parts = dir.split('\\').map((part, i) => {
    if (!i || !part) return part;
    hide ||= privateName.test(part) || !/^[\p{L}\p{N} _().+-]{1,72}$/u.test(part);
    return hide ? '[隐藏]' : part;
  });
  const clean = parts.join('\\');
  return [path.basename(clean) || parts[0], clean.length > 320 ? '…' + clean.slice(-319) : clean];
}

// Only emit fixed labels. Never quote model prose, error messages or tool output.
function errorSummary(text) {
  if (/权限|拒绝访问|permission denied|access denied|EACCES/i.test(text)) return '访问被拒绝';
  if (/授权|登录|认证|鉴权|unauthorized|401|403/i.test(text)) return '身份验证或授权失败';
  if (/限流|配额|额度|rate limit|quota|429/i.test(text)) return '请求受限或额度不足';
  if (/超时|timed? ?out|timeout/i.test(text)) return '请求超时';
  if (/网络|连接失败|network|ECONN|ENOTFOUND/i.test(text)) return '网络连接异常';
  if (/构建|编译|build|compile/i.test(text)) return '构建或编译失败';
  if (/测试|校验|test|validation/i.test(text)) return '测试或校验失败';
  return '任务未完成，请在 Codex 查看详情';
}

const topics = [
  [/QQ.*(?:通知|机器人)|qq[- ]?(?:bot|notify)/i, 'QQ 机器人通知'],
  [/部署|发布|deploy|release/i, '部署与发布'],
  [/修复|修正|bug\s*fix|fixed/i, '问题修复'],
  [/重构|refactor/i, '代码重构'],
  [/审查|评审|review/i, '代码审查'],
  [/安装|配置|设置|依赖|install|configur/i, '环境配置'],
  [/文档|说明书|readme|documentation/i, '文档处理'],
  [/动画|渲染|建模|blender|render/i, '建模与渲染'],
  [/界面|页面|布局|样式|frontend|layout/i, '界面开发'],
  [/构建|编译|build|compile/i, '构建与编译'],
  [/测试|校验|验证|test|validation/i, '测试与验证'],
  [/实现|修改|新增|更新|代码|implemented|updated/i, '代码与文件更新'],
  [/分析|检查|排查|调查|inspect|analysis/i, '检查与分析'],
];

function outcome(text) {
  if (/^\d{1,3} ?[+*×-] ?\d{1,3} ?= ?-?\d{1,6}$/.test(text)) return ['算术验证', text];
  const topic = topics.find(([pattern]) => pattern.test(text))?.[1] ?? '主线程任务';
  if (/未运行测试|未执行测试|未测试|tests? (?:not run|skipped)/i.test(text)) return [topic, '已回复，未运行测试'];
  if (/测试(?:全部|均|已)?通过|验证通过|(?:tests?|checks?) passed/i.test(text)) return [topic, '已回复，验证通过'];
  if (/已完成|已实现|已更新|已修复|已配置|已生成|completed|implemented/i.test(text)) return [topic, '已报告完成'];
  return [topic, text ? '主线程已回复' : '主线程已结束，未提供结果'];
}

export function formatEvent(input) {
  if (!['Stop', 'Interrupt'].includes(input?.hook_event_name) || input.agent_id || input.agent_type) return null;
  const [project, cwd] = location(input.cwd);
  const text = typeof input.last_assistant_message === 'string' ? input.last_assistant_message.slice(0, 4096).trim() : '';
  const model = typeof input.model === 'string' && /^[a-z][\w.-]{0,47}$/i.test(input.model) && !privateName.test(input.model) ? input.model : '未提供或已隐藏';
  const when = dateTime.format(new Date()) + '（北京时间）';
  const fields = ['项目：' + project];
  let status, title;
  if (input.hook_event_name === 'Interrupt' || ['interrupted', 'cancelled', 'canceled'].includes(input.status)) {
    status = 'interrupted';
    title = '任务中断';
    fields.push('工作目录：' + cwd, '中断时间：' + when);
  } else if (input.status === 'failed' || !!input.error ||
      /^(?:【(?:Codex )?任务失败】|\*{0,2}(?:任务失败|任务未完成|未能完成任务|无法完成(?:本次|该)?任务|task failed)\*{0,2}(?:[。！.!：:]|$))/i.test(text)) {
    status = 'failed';
    title = '任务失败';
    fields.push('错误摘要：' + errorSummary(typeof input.error === 'string' ? input.error.slice(0, 4096) : text), '工作目录：' + cwd);
  } else {
    status = 'completed';
    title = '任务完成';
    const [topic, result] = outcome(text);
    fields.push('模型：' + model, '任务摘要：' + topic, '执行结果：' + result, '工作目录：' + cwd, '完成时间：' + when);
  }
  return { status, content: '【Codex ' + title + '】\n\n' + fields.join('\n') };
}
