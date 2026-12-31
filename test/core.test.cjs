const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/core.js');

test('disabling the project introduction removes both footer lines from saved greetings', () => {
  const body = '您好，我做过实际项目';
  assert.equal(C.fixedConfig({}).includePluginIntro, true);
  assert.equal(C.greetingMessage(C.greetingMessage(body), '', {}, false), body);
});

test('daily salary lower bounds recognize daily amounts and never convert monthly or ambiguous salaries', () => {
  for (const [text, expected] of [['150-300元/天', 150], ['200～300元/日', 200], ['￥200 — ￥400元/天', 200],
    ['180至250元/天', 180], ['200元/天', 200], ['199.5-300元/天', 199.5], ['２００－３００元／天', 200]])
    assert.equal(C.dailySalaryMinimum(text), expected, text);
  for (const text of ['', '面议', '5-8K', '5000-8000元/月', '20-30元/小时', '100-200元/天或5000元/月', '300-200元/天'])
    assert.equal(C.dailySalaryMinimum(text), null, text);
});
test('minimum daily salary blocks analysis and both outbound action types, but equality passes', () => {
  const c = { ...C.defaults(), autoSend: true, openRejected: true, verifiedEmptyContact: true, minDailySalary: 200 };
  const s = C.emptyState(); s.task = C.createTask(c, Date.now());
  const job = { salary: '150-300元/天', city: '北京' };
  assert.equal(C.hardFilter(job, c).status, 'salaryRejected');
  for (const [kind, status] of [['contact', 'eligible'], ['openOnly', 'rejected']])
    assert.equal(C.canSend(s, c, Date.now(), kind, { key: 'test', job, status }), false);
  assert.equal(C.hardFilter({ salary: '200-300元/天', city: '北京' }, c).status, 'pass');
  assert.equal(C.hardFilter({ salary: '', city: '北京' }, c).status, 'pass');
  assert.equal(C.hardFilter({ salary: '100-150元/天', city: '北京' }, { ...c, minDailySalary: 0 }).status, 'pass');
  assert.equal(C.fixedConfig({ provider: 'qwen' }).minDailySalary, 0);
  assert.throws(() => C.validateConfig({ ...C.defaults(), minDailySalary: -1 }));
});

test('campus skips only the salary floor and keeps it for the next non-campus search', () => {
  const c = C.fixedConfig({ employmentMode: 'campus', minDailySalary: 200, autoSend: true, verifiedEmptyContact: true });
  const job = { salary: '150-300元/天', city: '北京' };
  const s = C.emptyState(); s.task = C.createTask(c, Date.now());
  assert.equal(C.hardFilter(job, c).status, 'pass');
  assert.equal(C.hardFilter({ ...job, city: '上海' }, c).status, 'rejected');
  assert.equal(C.hardFilter({ ...job, city: '' }, c).status, 'review');
  for (const [kind, status] of [['contact', 'eligible'], ['openOnly', 'rejected']]) {
    const entry = { key: 'test', job, status };
    assert.equal(C.canSend(s, c, Date.now(), kind, entry), true);
    assert.equal(C.canSend(s, { ...c, autoSend: false }, Date.now(), kind, entry), false);
  }
  for (const employmentMode of ['internship', 'fulltime'])
    assert.equal(C.hardFilter(job, { ...c, employmentMode }).status, 'salaryRejected');
});

test('manual job links require a BOSS detail URL and retain query parameters', () => {
  assert.deepEqual(C.jobLink(' https://www.zhipin.com/job_detail/job-1.html?securityId=test#old '),
    { jobId: 'job-1', url: 'https://www.zhipin.com/job_detail/job-1.html?securityId=test' });
  for (const url of ['javascript:alert(1)', 'http://www.zhipin.com/job_detail/j.html',
    'https://example.com/job_detail/j.html', 'https://u:p@www.zhipin.com/job_detail/j.html',
    'https://www.zhipin.com/web/geek/chat', 'not a URL']) assert.throws(() => C.jobLink(url));
});

test('debug mode defaults off and cannot change send or identity permissions', () => {
  assert.equal(C.defaults().debugMode, false);
  const c = C.fixedConfig({ debugMode: true }); C.validateConfig(c);
  assert.equal(c.autoSend, false); assert.equal(c.verifyChatWindow, undefined);
  assert.throws(() => C.validateConfig({ ...c, debugMode: 'true' }));
});


test('employment URL replaces duplicate types and preserves other search conditions', () => {
  const url = 'https://www.zhipin.com/web/geek/jobs?city=101010100&query=Python&jobType=1903&jobType=1901#example';
  const internship = new URL(C.employmentUrl(url, C.defaults()));
  assert.deepEqual(internship.searchParams.getAll('jobType'), ['1902']);
  assert.equal(internship.searchParams.get('query'), 'Python'); assert.equal(internship.hash, '#example');
  assert.equal(new URL(C.employmentUrl(url, { internshipOnly: false })).searchParams.get('jobType'), '1901');
  assert.throws(() => C.employmentUrl('https://other.example/web/geek/jobs', C.defaults()));
});
test('legacy employment choices migrate and campus settings survive export and import', () => {
  assert.equal(C.fixedConfig({ internshipOnly: false }).employmentMode, 'fulltime');
  assert.equal(C.fixedConfig({ internshipOnly: true }).employmentMode, 'internship');
  assert.throws(() => C.validateConfig(C.fixedConfig({ internshipOnly: 'false' })));
  for (const employmentMode of ['invalid', null, ['campus'], '__proto__'])
    assert.throws(() => C.validateConfig(C.fixedConfig({ employmentMode })));
  const saved = C.publicConfig({ internshipOnly: true, employmentMode: 'campus', minDailySalary: 200, apiKey: 'secret' });
  assert.equal(Object.hasOwn(saved, 'internshipOnly'), false);
  assert.equal(Object.hasOwn(saved, 'apiKey'), false);
  const imported = C.validateConfig(C.fixedConfig(saved));
  assert.equal(imported.employmentMode, 'campus');
  assert.equal(imported.minDailySalary, 200);
});
test('campus uses a single full-time and graduate filter on any city and preserves other URL fields', () => {
  const c = C.fixedConfig({ employmentMode: 'campus' });
  const base = 'https://www.zhipin.com/web/geek/jobs?city=101010100';
  assert.equal(C.employmentUrl(base, c), base + '&jobType=1901&experience=102');
  const url = 'https://www.zhipin.com/web/geek/jobs?city=101020100&query=Java%20AI&experience=103&experience=102&jobType=1902&jobType=1901#jobs';
  const campus = new URL(C.employmentUrl(url, c));
  assert.deepEqual(campus.searchParams.getAll('jobType'), ['1901']);
  assert.deepEqual(campus.searchParams.getAll('experience'), ['102']);
  assert.equal(campus.searchParams.get('city'), '101020100');
  assert.equal(campus.searchParams.get('query'), 'Java AI');
  assert.equal(campus.hash, '#jobs');
  const valid = base + '&query=Java%20AI&experience=102&jobType=1901';
  assert.equal(C.employmentUrl(valid, c), valid);
});
test('leaving campus removes 102 and retains unrelated experience selections', () => {
  const url = 'https://www.zhipin.com/web/geek/jobs?jobType=1901&experience=102&experience=104';
  for (const [employmentMode, type] of [['internship', '1902'], ['fulltime', '1901']]) {
    const target = new URL(C.employmentUrl(url, { employmentMode }));
    assert.deepEqual(target.searchParams.getAll('jobType'), [type]);
    assert.deepEqual(target.searchParams.getAll('experience'), ['104']);
  }
});
test('historical compaction preserves dedup keys, pending payloads and uncertain payloads', () => {
  const s = C.emptyState(), old = 1;
  for (const status of ['sent', 'pending', 'uncertain']) s.outbox.push({ id: status, key: 'job', kind: 'contact', status, createdAt: old, payload: { text: '旧正文' } });
  assert.equal(C.compactHistory(s, 40 * 86400000), 1);
  assert.equal(s.outbox[0].key, 'job'); assert.equal(s.outbox[0].payload, undefined);
  assert.ok(s.outbox[1].payload); assert.ok(s.outbox[2].payload);
  assert.equal(C.compactHistory(s, 40 * 86400000), 0);
});
test('runtime statistics separate confirmed sends from open-only actions and uncertain sends', () => {
  const s = C.emptyState(); s.entries.a = { analysis: { score: 80 }, status: 'eligible' }; s.entries.b = { status: 'review', retry: {} };
  s.outbox = [{ kind: 'contact', status: 'sent' }, { kind: 'openOnly', status: 'sent' }, { kind: 'reply', status: 'uncertain' }];
  const { contactCounts, contactViews, ...totals } = C.runtimeStats(s, C.defaults(), Date.now());
  assert.deepEqual(totals, { analyzed: 1, processing: 0, sent: 1, uncertain: 1, retrying: 1, manual: 0 });
  assert.equal(contactCounts['历史任务未发送'], 1);
  assert.equal(contactViews.size, 1);
});

test('contact reasons follow the saved mode, interval deadline, quota and task lifecycle without writing to state', () => {
  const now = 1_800_000_000_000, c = C.defaults(), s = C.emptyState();
  s.task = C.createTask(c, now);
  const entry = s.entries.a = { key: 'a', taskId: s.task.id, status: 'eligible', analysis: { score: 90, greeting: '您好' } };
  const check = (label, reason, at = now) => {
    const before = structuredClone(s);
    const stats = C.runtimeStats(s, c, at), view = stats.contactViews.get(entry);
    assert.equal(view.label, label);
    assert.match(view.reason, reason);
    assert.equal(stats.contactCounts[label], 1);
    assert.equal(Object.values(stats.contactCounts).reduce((a, b) => a + b), 1);
    assert.deepEqual(s, before);
  };
  check('试运行预览', /自动发送/);
  c.autoSend = true;
  check('等待发送', /调度/);
  s.lastSendAt = now - 150001;
  check('等待发送间隔', /180 秒.*30 秒/);
  check('等待发送间隔', /剩余 1 秒/, now + 29998);
  check('等待发送', /调度/, now + 29999);
  s.task.contacts = c.maxContacts;
  check('额度已满', /50\/50/);
  s.task.status = 'paused';
  check('历史任务未发送', /暂停/);
  s.task.status = 'stopped';
  check('历史任务未发送', /停止/);
  s.task.status = 'running'; s.task.endAt = now;
  check('历史任务未发送', /时段/);
  s.task = C.createTask(c, now + 1); c.autoSend = false;
  check('历史任务未发送', /不会自动补发/);
});

test('reserved contacts, handoffs, duplicates and hidden entries never inflate the waiting counts', () => {
  const now = Date.now(), c = { ...C.defaults(), autoSend: true, maxContacts: 1 }, s = C.emptyState();
  s.task = C.createTask(c, now);
  const add = (key, patch) => s.entries[key] = { key, taskId: s.task.id, status: 'eligible', analysis: { score: 88, greeting: '您好' }, ...patch };
  const active = add('active'), next = add('next'), manual = add('manual', { handoff: true });
  const duplicate = add('duplicate'), hidden = add('hidden', { hidden: true });
  s.outbox.push({ key: duplicate.key, kind: 'contact', status: 'uncertain' });
  const item = C.reserve(s, c, now, 'contact', active, {});
  const stats = C.runtimeStats(s, c, now);
  assert.equal(stats.processing, 1);
  assert.equal(stats.contactViews.get(active).label, '首聊处理中');
  assert.equal(stats.contactViews.get(next).label, '额度已满');
  assert.equal(stats.contactViews.get(manual).label, '待人工处理');
  assert.equal(stats.contactViews.get(duplicate).label, '发送待核实');
  assert.equal(stats.contactViews.has(hidden), false);
  assert.deepEqual(stats.contactCounts, { 等待发送: 0, 等待发送间隔: 0, 试运行预览: 0, 额度已满: 1, 历史任务未发送: 0 });
  item.status = 'uncertain'; active.handoff = true;
  const after = C.runtimeStats(s, c, now);
  assert.equal(after.processing, 0);
  assert.equal(after.contactViews.has(active), false);
});

test('employment wording and daily pay do not override BOSS search type', () => {
  for (const description of ['只招全职，不接受实习生', '不招实习生', '实习生勿投', '非实习岗位', '不考虑在校实习生', '谢绝实习生']) {
    for (const salary of ['20-30K', '200元/天']) {
      assert.equal(C.hardFilter({ title: '后端开发', city: '北京', description, salary }, C.defaults()).status, 'pass', description);
    }
  }
});
test('internship offers, daily pay and non-exclusion negations remain eligible', () => {
  for (const description of ['招聘实习生，不要求实习经历', '接受实习或全职', '实习生不需要工作经验', '不接受加班，招聘实习生']) {
    assert.equal(C.hardFilter({ city: '北京', description }, C.defaults()).status, 'pass', description);
  }
  assert.equal(C.hardFilter({ city: '北京', title: '开发', salary: '200元/天' }, C.defaults()).status, 'pass');
  assert.equal(C.hardFilter({ city: '北京', description: '不招实习生' }, { ...C.defaults(), employmentMode: 'fulltime' }).status, 'pass');
});
const now = Date.parse('2026-10-14T02:00:00Z');
test('old manually entered category names are discarded during config normalization', () => {
  assert.equal(Object.hasOwn(C.defaults(), 'categoryLabels'), false);
  assert.equal(Object.hasOwn(C.fixedConfig({ categoryLabels: '不会存在的岗位类别' }), 'categoryLabels'), false);
});
test('greetings append the new introduction and URL once without a trailing AI notice', () => {
  const greeting = C.greetingMessage('您好，我做过实际项目');
  assert.ok(greeting.includes(C.PROJECT_URL)); assert.equal(greeting.endsWith(C.AI_NOTICE), false);
  assert.ok(greeting.includes(C.PROJECT_INTRO));
  assert.equal(C.greetingMessage(greeting), greeting);
  assert.equal(C.greetingMessage(''), '');
  const legacy = C.greetingMessage('您好\n自动发送项目：' + C.PROJECT_URL + '\n' + C.AI_NOTICE);
  assert.ok(legacy.includes(C.PROJECT_INTRO));
  assert.equal(legacy.split(C.PROJECT_URL).length - 1, 1);
  assert.equal(C.greetingMessage(legacy), legacy);
});
const setup = () => {
  const c = { ...C.defaults(), autoSend: true }, s = C.emptyState();
  s.task = C.createTask(c, now);
  const entry = { key: C.pair({ jobId: 'j', recruiterId: 'r' }), status: 'eligible' };
  s.entries[entry.key] = entry;
  return { c, s, entry };
};
test('defaults implement Beijing internships and independent refresh/send clocks', () => {
  const c = C.defaults();
  assert.equal(c.employmentMode, 'internship'); assert.equal(c.requiredCity, '北京');
  assert.equal(c.autoSend, false); assert.equal(c.sendIntervalSeconds, 180);
  assert.equal(C.randomDelay(c, () => 0), 10000);
  assert.equal(C.randomDelay(c, () => 0.999999), 60000);
  assert.equal(C.randomDelay(c, () => 0.5), 35000);
});

test('open-only requires verification but does not consume quota or send spacing and is never repeated', () => {
  const { s, c, entry } = setup(); entry.status = 'rejected';
  assert.equal(C.canSend(s, c, now, 'openOnly', entry), false);
  c.verifiedEmptyContact = true; assert.equal(C.canSend(s, c, now, 'openOnly', entry), true);
  s.task.contacts = c.maxContacts; s.lastSendAt = now - 1;
  assert.equal(C.canSend(s, c, now, 'openOnly', entry), true);
  const item = C.reserve(s, c, now, 'openOnly', entry, {});
  assert.equal(s.task.contacts, c.maxContacts); assert.equal(s.lastSendAt, now - 1);
  assert.equal(entry.status, 'rejected'); assert.equal(entry.openOnlyStatus, 'pending');
  assert.equal(C.canSend(s, c, now + 999999, 'openOnly', entry), false);
  item.status = 'opened'; C.clearActivity(s); assert.equal(s.entries[entry.key].hidden, true);
});

test('configuration rejects invalid schedules, bounds and inverted jitter', () => {
  for (const overrides of [{ maxContacts: 0 }, { threshold: NaN }, { sendIntervalSeconds: 1.5 },
    { refreshMinSeconds: 61, refreshMaxSeconds: 60 }, { scheduleEnabled: true },
    { scheduleEnabled: true, startTime: '09:00', stopTime: '09:00' }]) {
    assert.throws(() => C.validateConfig({ ...C.defaults(), ...overrides }));
  }
});
test('AI timeout defaults migrate to 180 seconds and allow only bounded whole seconds', () => {
  assert.equal(C.fixedConfig({ provider: 'qwen' }).aiTimeoutSeconds, 180);
  for (const aiTimeoutSeconds of [29, 601, 60.5, '180', NaN]) assert.throws(() => C.validateConfig({ ...C.defaults(), aiTimeoutSeconds }));
  for (const aiTimeoutSeconds of [30, 180, 600]) assert.doesNotThrow(() => C.validateConfig({ ...C.defaults(), aiTimeoutSeconds }));
});
test('provider endpoints and models are fixed and reject unknown providers', () => {
  assert.equal(C.fixedConfig().baseUrl, 'https://maas.qianwenaiapi.com/compatible-mode/v1');
  assert.equal(C.fixedConfig({ provider: 'qwen', model: 'override' }).model, 'qwen3.8-flash');
  const deepseek = C.fixedConfig({ provider: 'deepseek', model: 'override' });
  assert.equal(deepseek.baseUrl, 'https://api.deepseek.com'); assert.equal(deepseek.model, 'deepseek-flash');
  const mimo = C.fixedConfig({ provider: 'mimo', model: 'override' });
  assert.equal(mimo.baseUrl, 'https://api.xiaomimimo.com/v1'); assert.equal(mimo.model, 'mimo-v2.6-flash');
  assert.throws(() => C.fixedConfig({ provider: 'other' }));
  assert.throws(() => C.fixedConfig({ provider: '__proto__' }));
});
test('DeepSeek defaults to Flash and persists Pro without changing the key or exporting it', () => {
  const legacy = { provider: 'deepseek', baseUrl: 'https://api.deepseek.com', apiKey: 'test-key' };
  const flash = C.fixedConfig(legacy);
  assert.equal(flash.model, 'deepseek-flash');
  const pro = C.fixedConfig({ ...flash, model: 'deepseek-v4-pro' });
  assert.equal(pro.apiKey, legacy.apiKey);
  assert.equal(pro.model, 'deepseek-v4-pro');
  assert.equal(C.fixedConfig({ ...pro, model: flash.model }).apiKey, legacy.apiKey);
  const exported = C.publicConfig(pro);
  assert.equal('apiKey' in exported, false);
  assert.equal(C.fixedConfig(exported).model, pro.model);
  assert.equal(C.fixedConfig({ ...pro, model: '__proto__' }).model, flash.model);
  assert.equal(C.fixedConfig({ ...pro, provider: 'mimo' }).apiKey, '');
  assert.equal(C.fixedConfig({ ...pro, provider: 'mimo' }).model, C.PROVIDERS.mimo.model);
});
test('legacy endpoint migration clears credentials only when destination changes', () => {
  const same = C.fixedConfig({ ...C.defaults(), apiKey: 'test-key', model: 'legacy-model' });
  assert.equal(same.apiKey, 'test-key'); assert.equal(same.model, 'qwen3.8-flash');
  const changed = C.fixedConfig({ ...C.defaults(), apiKey: 'test-key', baseUrl: 'https://old.example/v1', autoSend: true });
  assert.equal(changed.apiKey, ''); assert.equal(changed.autoSend, false);
  assert.equal(changed.baseUrl, C.PROVIDERS.qwen.baseUrl);
});
test('Beijing internship hard filter never infers from body mentioning the city', () => {
  const c = C.defaults();
  assert.equal(C.hardFilter({ employmentType: '全职', city: '北京' }, c).status, 'pass');
  assert.equal(C.hardFilter({ employmentType: '实习', city: '上海' }, c).status, 'rejected');
  assert.equal(C.hardFilter({ employmentType: '实习', city: '北京·海淀区' }, c).status, 'pass');
  assert.equal(C.hardFilter({ description: '北京实习生', employmentType: '', city: '' }, c).status, 'review');
  assert.equal(C.hardFilter({ employmentType: '实习/全职', city: '北京' }, c).status, 'pass');
});
test('internship text and daily salary are alternative positive signals', () => {
  const c = C.defaults();
  for (const salary of ['200-300元/天', '150／天', '日薪200元', '每日 200 元', '200元一天', '按天计薪']) {
    assert.equal(C.hardFilter({ employmentType: '全职', salary, city: '北京' }, c).status, 'pass', salary);
  }
  assert.equal(C.hardFilter({ description: '招聘开发实习生', salary: '4-6K/月', city: '北京' }, c).status, 'pass');
  assert.equal(C.hardFilter({ title: '实习生', city: '北京' }, c).status, 'pass');
  assert.equal(C.hardFilter({ salary: '8-12K/月', city: '北京' }, c).status, 'pass');
  assert.equal(C.hardFilter({ salary: '200元/天', city: '上海' }, c).status, 'rejected');
  assert.equal(C.hardFilter({ salary: '200元/天', city: '' }, c).status, 'review');
  assert.equal(C.hardFilter({ description: '餐补20元/天', salary: '8K/月', employmentType: '全职', city: '北京' }, c).status, 'pass');
});
test('AI disclosure is appended once to greetings and replies, including old queued text', () => {
  assert.equal(C.aiMessage('您好'), '您好');
  assert.equal(C.aiMessage(C.aiMessage('您好')), C.aiMessage('您好'));
  assert.equal(C.aiMessage('您好\n' + C.AI_NOTICE + '\n' + C.AI_NOTICE), C.aiMessage('您好'));
  assert.equal(C.aiMessage(''), '');
  assert.equal(C.analysis({ score: 90, suitable: true, uncertain: false, reason: '符合', doubts: [], greeting: '您好' }).greeting.endsWith(C.AI_NOTICE), false);
});
test('known personal names are replaced at the final message boundary', () => {
  const result = C.anonymousMessage('您好赵女士，我是张小明，来自示例大学。', '姓名：张小明。\n学校：示例大学', { recruiterName: '赵女士' });
  assert.equal(result.includes('张小明'), false); assert.equal(result.includes('赵女士'), false);
  assert.ok(result.includes('示例大学')); assert.equal(result.endsWith(C.AI_NOTICE), false);
});
test('daily Beijing window start inclusive/end exclusive independent of host timezone', () => {
  const c = { ...C.defaults(), scheduleEnabled: true, startTime: '09:00', stopTime: '18:00' };
  assert.equal(C.schedule(c, Date.parse('2026-10-14T00:59:59Z')).active, false);
  assert.equal(C.schedule(c, Date.parse('2026-10-14T01:00:00Z')).active, true);
  assert.equal(C.schedule(c, Date.parse('2026-10-14T10:00:00Z')).active, false);
});
test('overnight window has same ID on both sides of midnight', () => {
  const c = { ...C.defaults(), scheduleEnabled: true, startTime: '22:00', stopTime: '02:00' };
  const a = C.schedule(c, Date.parse('2026-10-14T15:00:00Z'));
  const b = C.schedule(c, Date.parse('2026-10-14T17:00:00Z'));
  assert.equal(a.active, true); assert.equal(b.active, true); assert.equal(a.id, b.id);
  assert.equal(C.schedule(c, Date.parse('2026-10-14T18:00:00Z')).active, false);
});
test('resume from frozen tab cannot send after deadline or in next window', () => {
  const { c, s, entry } = setup();
  s.task.endAt = now + 1000;
  assert.equal(C.canSend(s, c, now + 1000, 'contact', entry), false);
  c.scheduleEnabled = true; c.startTime = '09:00'; c.stopTime = '18:00';
  s.task.endAt = now + 86400000 * 5; s.task.windowId = C.schedule(c, now).id;
  assert.equal(C.allowed(s, c, now + 86400000), false);
});
test('manual new task resets quota, persistent spacing and dedupe survive', () => {
  const { c, s, entry } = setup();
  C.reserve(s, c, now, 'contact', entry, { text: '你好' });
  assert.equal(s.task.contacts, 1); assert.equal(entry.status, 'uncertain');
  s.task = C.createTask(c, now + 1000);
  assert.equal(s.task.contacts, 0); assert.equal(s.lastSendAt, now);
  assert.equal(s.entries[entry.key].status, 'uncertain');
  assert.equal(C.canSend(s, c, now + 1000, 'contact', entry), false);
});
test('stopping cancels permission for every pending outbound type', () => {
  const { c, s, entry } = setup(); entry.status = 'contacted'; s.task.status = 'stopped';
  for (const kind of ['contact', 'reply', 'resume']) assert.equal(C.canSend(s, c, now, kind, entry), false);
});
test('job dedupe key requires recruiter and job and avoids delimiter collisions', () => {
  assert.throws(() => C.pair({ jobId: 'j' }));
  assert.notEqual(C.pair({ recruiterId: 'a:b', jobId: 'c' }), C.pair({ recruiterId: 'a', jobId: 'b:c' }));
  assert.notEqual(C.pair({ recruiterId: 'a', jobId: '1' }), C.pair({ recruiterId: 'a', jobId: '2' }));
});
test('AI malformed values and blank greetings fail closed', () => {
  const good = { score: 88, suitable: true, uncertain: false, reason: '符合', doubts: [], greeting: '您好' };
  assert.equal(C.analysis(JSON.stringify(good)).score, 88);
  for (const bad of ['nonsense', '{}', JSON.stringify({ ...good, score: '90' }), JSON.stringify({ ...good, greeting: '' }), JSON.stringify({ ...good, score: 101 })]) assert.throws(() => C.analysis(bad));
  assert.equal(C.decide({ ...good, uncertain: true }, C.defaults()), 'eligible');
  assert.equal(C.decide({ ...good, score: 79 }, C.defaults()), 'rejected');
});
test('score alone decides AI eligibility regardless of suitable or uncertain flags', () => {
  for (const suitable of [true, false]) for (const uncertain of [true, false]) {
    assert.equal(C.decide({ score: 62, suitable, uncertain }, { threshold: 60 }), 'eligible');
    assert.equal(C.decide({ score: 80, suitable, uncertain }, { threshold: 80 }), 'eligible');
    assert.equal(C.decide({ score: 79, suitable, uncertain }, { threshold: 80 }), 'rejected');
  }
});

function scoredJob(parts = {}, extra = {}) {
  return { suitable: true, uncertain: false, reason: '核心要求匹配，加分经历尚未证实。', doubts: [], greeting: '您好，我对该岗位感兴趣',
    greetingEvidence: ['开发过前端项目'], hasBonusRequirements: true, scoreBreakdown: { skills: 27, experience: 17, requirements: 18, preferences: 18, bonus: 0, ...parts }, ...extra };
}

test('evidence recovery discards unsupported claims and quotes a real transferable fact', () => {
  const resume = '姓名：测试\n熟悉 Python，开发过运动数据处理项目。';
  const recovered = C.scoredAnalysis(scoredJob({}, { greeting: '我有十年生产训练经验', greetingEvidence: ['虚构经历'] }), resume, { recoverEvidence: true });
  assert.equal(recovered.evidenceRecovered, true);
  assert.ok(recovered.greeting.includes('熟悉 Python，开发过运动数据处理项目。'));
  assert.equal(recovered.greeting.includes('十年'), false);
  assert.equal(recovered.score, 80);
  const neutral = C.scoredAnalysis(scoredJob({}, { greetingEvidence: [] }), '姓名：测试', { recoverEvidence: true });
  assert.equal(neutral.greetingEvidence.length, 0); assert.ok(neutral.greeting.includes('进一步了解工作内容'));
  assert.throws(() => C.scoredAnalysis(scoredJob({ skills: 999 }, { greetingEvidence: [] }), resume, { recoverEvidence: true }), /评分超出/);
});
test('weighted job score is calculated by code and optional conditions contribute at most ten points', () => {
  assert.equal(C.SCORING.reduce((sum, part) => sum + part.max, 0), 100);
  assert.deepEqual(C.SCORING.map(part => part.max), [30, 20, 20, 20, 10]);
  const withoutBonus = C.scoredAnalysis(JSON.stringify(scoredJob({}, { score: 999 })));
  const fullBonus = C.scoredAnalysis(scoredJob({ bonus: 10 }));
  assert.equal(withoutBonus.score, 80); assert.equal(fullBonus.score, 90); assert.equal(withoutBonus.scoringVersion, 2);
  assert.equal(C.decide(withoutBonus, C.defaults()), 'eligible');
  assert.equal(withoutBonus.greeting.endsWith(C.AI_NOTICE), false);
});
test('a job without optional requirements receives the neutral bonus value rather than a penalty', () => {
  const result = C.scoredAnalysis(scoredJob({}, { hasBonusRequirements: false }));
  assert.equal(result.scoreBreakdown.bonus, 10); assert.equal(result.score, 90);
});
test('malformed breakdowns, missing classifications and out-of-range parts are rejected', () => {
  for (const parts of [{ bonus: 11 }, { skills: -1 }, { skills: 31 }, { experience: 21 }, { preferences: 21 }, { experience: '22' }, { preferences: Infinity }, { requirements: NaN }]) {
    assert.throws(() => C.scoredAnalysis(scoredJob(parts)));
  }
  for (const extra of [{ scoreBreakdown: null }, { scoreBreakdown: [] }, { hasBonusRequirements: 'false' }, { hasBonusRequirements: undefined }, { scoreBreakdown: { skills: 40 } }, { scoreBreakdown: { ...scoredJob().scoreBreakdown, extra: 1 } }]) {
    assert.throws(() => C.scoredAnalysis(scoredJob({}, extra)));
  }
});
test('preference scoring can change a total by twenty points and stores the applied rubric', () => {
  const low = C.scoredAnalysis(scoredJob({ preferences: 0 }));
  const high = C.scoredAnalysis(scoredJob({ preferences: 20 }, { scoringVersion: 1, scoreMaxima: { preferences: 5 } }));
  assert.equal(high.score - low.score, 20); assert.equal(high.scoringVersion, 2); assert.equal(high.scoreMaxima.preferences, 20);
  assert.equal(high.scoreMaxima.skills, 30); assert.equal(high.scoreMaxima.experience, 20);
});
test('visible scored jobs are skipped by job ID but hidden, unscored or approved retries are not', () => {
  const entry = { job: { jobId: 'job1' }, analysis: { score: 0 } };
  assert.equal(C.hasVisibleScore({ x: entry }, 'job1'), true);
  assert.equal(C.hasVisibleScore({ x: entry }, 'job2'), false);
  assert.equal(C.hasVisibleScore({ x: { ...entry, hidden: true } }, 'job1'), false);
  assert.equal(C.hasVisibleScore({ x: { ...entry, analysis: null } }, 'job1'), false);
  assert.equal(C.hasVisibleScore({ x: { ...entry, analysis: { score: '80' } } }, 'job1'), false);
  assert.equal(C.hasVisibleScore({ x: entry, y: { ...entry, retryApproved: true } }, 'job1'), false);
});
test('weighted totals retain one decimal place and enforce the displayed threshold', () => {
  const result = C.scoredAnalysis(scoredJob({ skills: 26.85 }));
  assert.equal(result.score, 79.9); assert.equal(C.decide(result, C.defaults()), 'rejected');
  assert.equal(C.scoredAnalysis(scoredJob({ skills: 30, experience: 20, requirements: 20, preferences: 20, bonus: 10 })).score, 100);
});
test('greeting experience requires actual resume excerpts and rejects invented evidence', () => {
  const resume = '熟悉 JavaScript，开发过前端项目。';
  assert.equal(C.scoredAnalysis(scoredJob(), resume).greetingEvidence[0], '开发过前端项目');
  for (const greetingEvidence of [[], ['带领十人团队提升性能50%'], ['项目'], undefined]) {
    assert.throws(() => C.scoredAnalysis(scoredJob({}, { greetingEvidence }), resume), /简历原文依据/);
  }
});
test('AI disclosure only proves an outgoing AI message, not a recruiter quotation', () => {
  assert.equal(C.firstContactStatus([]), 'empty');
  assert.equal(C.firstContactStatus([{ role: 'candidate', text: '您好' + C.AI_NOTICE }]), 'ai-sent');
  assert.equal(C.firstContactStatus([{ role: 'candidate', text: '平台默认招呼' }]), 'manual-sent');
  assert.equal(C.firstContactStatus([{ role: 'recruiter', text: C.AI_NOTICE }]), 'incoming-or-unknown');
});
test('local sent and uncertain records prevent contact even if the entry is accidentally eligible', () => {
  for (const status of ['sent', 'pending', 'uncertain', 'duplicate']) {
    const { s, c, entry } = setup(); s.outbox.push({ key: entry.key, kind: 'contact', status });
    assert.equal(C.canSend(s, c, now, 'contact', entry), false);
  }
  const { s, c, entry } = setup(); s.outbox.push({ key: entry.key, kind: 'contact', status: 'reviewed-not-sent' });
  assert.equal(C.canSend(s, c, now, 'contact', entry), true);
});
test('clear activity removes pending items while retaining dedupe and spacing records', () => {
  const { s, c, entry } = setup();
  s.logs = [{ message: '旧日志' }]; s.task.contacts = 7; s.task.visited = ['old-job']; s.lastSendAt = now;
  s.entries[entry.key].status = 'contacted'; s.entries[entry.key].pendingReply = { text: '排队回复' };
  s.entries.review = { key: 'review', status: 'review' }; s.entries.eligible = { key: 'eligible', status: 'eligible' };
  s.entries.uncertain = { key: 'uncertain', status: 'uncertain', handoff: true };
  s.entries.existing = { key: 'existing', status: 'existing' };
  s.outbox.push({ id: 'old', key: entry.key, status: 'sent' });
  C.clearActivity(s);
  assert.deepEqual(s.logs, []); assert.equal(s.entries.review, undefined); assert.equal(s.entries.eligible, undefined);
  assert.equal(s.entries[entry.key].status, 'contacted'); assert.equal(s.entries[entry.key].hidden, true);
  assert.equal(s.entries[entry.key].pendingReply, undefined); assert.equal(s.entries.uncertain.handoff, true);
  assert.equal(s.entries.existing.hidden, true); assert.equal(s.outbox.length, 1);
  assert.equal(s.lastSendAt, now); assert.equal(s.task.contacts, 7); assert.deepEqual(s.task.visited, ['old-job']);
  assert.equal(C.canSend(s, c, now + 1000, 'reply', s.entries[entry.key]), false);
});
test('important incoming matters always transfer to human', () => {
  for (const text of ['明天面试可以吗', '期望薪资多少', '加一下微信', '什么时候到岗', '发验证码']) assert.equal(C.sensitive(text), true);
  assert.equal(C.sensitive('用过哪些前端框架'), false);
});
test('API address is normalized and must be HTTPS without embedded credentials', () => {
  assert.equal(C.endpoint('https://api.deepseek.com'), 'https://api.deepseek.com/chat/completions');
  assert.equal(C.endpoint('https://dashscope.aliyuncs.com/compatible-mode/v1/'), 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions');
  assert.equal(C.endpoint('https://example.com/v1/chat/completions'), 'https://example.com/v1/chat/completions');
  for (const url of ['http://example.com', 'https://key@example.com', 'https://example.com?key=secret', 'https://example.com#x']) assert.throws(() => C.endpoint(url));
});
test('export omits API key', () => {
  const c = { ...C.defaults(), apiKey: 'secret-test-value' };
  assert.equal(JSON.stringify(C.publicConfig(c)).includes('secret-test-value'), false);
});
test('custom endpoint has one completion suffix and network errors give exact-host guidance', () => {
  const target = C.endpoint('https://maas.qianwenaiapi.com/compatible-mode/v1');
  assert.equal(target, 'https://maas.qianwenaiapi.com/compatible-mode/v1/chat/completions');
  const error = C.networkFailure(target, { error: 'not permitted: secret-fake-key' });
  assert.match(error, /油猴拒绝了跨域访问/); assert.match(error, /@connect maas\.qianwenaiapi\.com/);
  assert.equal(error.includes('secret-fake-key'), false);
});
test('network diagnostics do not confuse missing HTTP response with invalid credentials', () => {
  assert.match(C.networkFailure('https://example.com', {}), /尚不能判断 Key 或模型/);
  assert.match(C.networkFailure('https://example.com', { error: 'ERR_NAME_NOT_RESOLVED' }), /域名解析失败/);
  assert.match(C.httpFailure(401), /认证失败/); assert.match(C.httpFailure(404), /接口路径或模型不存在/);
});
test('multi-tab lease elects one deterministic winner and expires stale tabs', () => {
  const a = { owner: 'a', claimedAt: 1, expires: 100 }, b = { owner: 'b', claimedAt: 1, expires: 100 };
  assert.equal(C.leaseWinner([b, a], 5), 'a');
  assert.equal(C.leaseWinner([a, { ...b, expires: 200 }], 100), 'b');
  assert.equal(C.leaseWinner([a, b], 101), null);
});




test('all configured action delays share the configured random range with an independent base', () => {
  const c = { ...C.defaults(), refreshMinSeconds: 10, refreshMaxSeconds: 60,
    beforeOpenSeconds: 2, beforeSendSeconds: 4, nextJobSeconds: 5 };
  for (const key of ['beforeOpenSeconds', 'beforeSendSeconds', 'nextJobSeconds']) {
    assert.equal(C.actionDelay(c, key, () => 0), (c[key] + 10) * 1000);
    assert.equal(C.actionDelay(c, key, () => .999), (c[key] + 60) * 1000);
    assert.throws(() => C.validateConfig({ ...c, [key]: -1 }));
    assert.throws(() => C.validateConfig({ ...c, [key]: 3601 }));
  }
  assert.equal(C.fixedConfig({}).beforeOpenSeconds, 0);
});


test('receipt matching requires the actual sent body and outbound direction, allowing display whitespace only', () => {
  assert.equal(C.receiptMatches({ role: 'candidate', text: '你好\r\n\n项目介绍' }, '你好\n项目介绍'), true);
  assert.equal(C.receiptMatches({ role: 'candidate', text: '不一样的消息 AI' }, '你好'), false);
  assert.equal(C.receiptMatches({ role: 'recruiter', text: '你好' }, '你好'), false);
  assert.equal(C.receiptMatches({ role: 'candidate', text: '' }, ''), false);
  assert.equal(C.receiptMatches({ role: 'candidate', text: '你好', rich: true }, '你好'), false);
});


test('retired chat verification option is stripped from old imported configurations', () => {
  for (const value of [true, false, 'false']) {
    const c = C.validateConfig(C.fixedConfig({ verifyChatWindow: value }));
    assert.equal(Object.hasOwn(c, 'verifyChatWindow'), false);
    assert.equal(Object.hasOwn(C.publicConfig(c), 'verifyChatWindow'), false);
  }
});


test('retired configuration and profile fields cannot block import or leak into exports', () => {
  const c = C.fixedConfig({ maxReplies: 0, resumeName: 42, verifyChatWindow: true,
    profile: { verifiedReply: 'invalid', verifiedResume: true, resumeOpen: 123, resumeReceipt: '.old', composer: '#custom-input' } });
  assert.doesNotThrow(() => C.validateConfig(c));
  const result = C.publicConfig(c);
  for (const key of ['maxReplies', 'resumeName', 'verifyChatWindow']) assert.equal(Object.hasOwn(result, key), false);
  assert.deepEqual(result.profile, { composer: '#custom-input' });
  assert.equal(C.defaults().maxReplies, undefined); assert.equal(C.defaults().resumeName, undefined);
});

test('core reservations reject removed and unknown actions without consuming quotas', () => {
  const { c, s, entry } = setup();
  for (const kind of ['reply', 'resume', 'history', 'unknown']) {
    assert.equal(C.canSend(s, c, now, kind, entry), false);
    assert.throws(() => C.reserve(s, c, now, kind, entry, {}));
  }
  assert.equal(s.outbox.length, 0); assert.equal(s.task.contacts, 0);
  assert.equal(C.canSend(s, c, now, 'contact', entry), true);
  assert.equal(Object.hasOwn(s.task, 'replies'), false);
});

test('a later contact still observes the shared send interval after quota reset', () => {
  const { c, s, entry } = setup(); C.reserve(s, c, now, 'contact', entry, {});
  s.task = C.createTask(c, now + 1000);
  const next = { key: 'different', status: 'eligible' };
  assert.equal(C.canSend(s, c, now + 179999, 'contact', next), false);
  assert.equal(C.canSend(s, c, now + 180000, 'contact', next), true);
});
