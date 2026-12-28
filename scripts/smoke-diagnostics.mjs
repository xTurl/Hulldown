import assert from 'node:assert/strict';

// Only the isolated installer profile is used. Do not write a diagnostic file
// through an alternate IPC path: native save/export has its own dialog tests.
export async function checkDiagnostics(evaluate, mode) {
  const preview = () => evaluate("window.api.diagnostics({action:'preview'}).then(result=>result.report)");
  if (mode === 'restart') {
    const report = await preview();
    assert(report.includes('>>> PROBLEM'), 'Missing incident from previous run');
    assert(report.includes('quit ok'), 'Previous shutdown not recorded');
  }
  await evaluate(`(async () => {
    await window.api.diagnostics({action:'verbose', area:'all', next:false});
    try { await window.api.getSessionReview({period:'private_test_value'}); } catch { /* Invalid IPC */ }
    window.dispatchEvent(new ErrorEvent('error',{message:'private_test_value'}));
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
    await window.api.diagnosticEvent('problem','warn',{route:'/settings',modal:'none',width:innerWidth,height:innerHeight});
  })()`);
  const report = await preview();
  for (const fragment of [
    'TXT v1',
    'preload-ready',
    'vue-ready',
    'sqlite-ready',
    'session-sample',
    'failure-validation',
    'window-error',
    'offline warn',
    'online ok',
    '>>> PROBLEM',
    'scan-complete',
    'scan-applied',
  ]) {
    assert(report.includes(fragment), 'Missing diagnostic code ' + fragment);
  }
  assert.match(report, /build [a-f0-9-]{36}/);
  assert(
    !/private_test_value|TestPlayer|\.wotreplay|1234567890123456789|Replays with spaces|application_id=/i.test(report),
  );
  await evaluate("window.api.diagnostics({action:'stop'})");
  console.log(mode, 'diagnostics and redaction OK');
}
