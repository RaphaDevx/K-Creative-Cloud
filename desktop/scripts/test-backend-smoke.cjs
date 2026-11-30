'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {checkBackend} = require('./check-backend.cjs');
const fixture = `
const http = require('node:http');
http.createServer((req,res)=>{
  if (!process.env.OPEN && req.headers['x-k-creative-token'] !== process.env.K_CREATIVE_TOKEN) {res.writeHead(403);return res.end();}
  if ((req.url === '/creative' || req.url === '/workspace')) return res.end('<html><body>Creative</body></html>');
  res.end(JSON.stringify({service:'k-creative',version:process.env.FIXTURE_VERSION || '0.4.3'}));
}).listen(Number(process.env.K_CREATIVE_PORT),'127.0.0.1');
`;
const options = {command: process.execPath, args: ['-e', fixture], resources: '/fixture', version: '0.4.3', timeoutMs: 3000};
test('packaged process readiness requires correct release, auth and real page', async () => {
  const result = await checkBackend(options);
  assert.equal(result.authenticated_health, true); assert.equal(result.unauthenticated_rejected, true); assert.equal(result.creative_page, true);
});
test('running backend with old release cannot pass readiness', async () => {
  await assert.rejects(checkBackend({...options, env: {...process.env, FIXTURE_VERSION:'0.4.0'}}), /version mismatch/);
});
test('unprotected backend cannot pass packaged smoke', async () => {
  await assert.rejects(checkBackend({...options, env: {...process.env, OPEN:'1'}}), /unauthenticated/);
});
test('backend early exit fails without waiting for the readiness deadline', async () => {
  await assert.rejects(checkBackend({...options,args:['-e','process.exit(7)']}), /exited before readiness/);
});
test('non-listening process hits bounded startup deadline and is stopped', async () => {
  await assert.rejects(checkBackend({...options,args:['-e','setInterval(()=>{},1000)'],timeoutMs:200}), /readiness timeout/);
});
