import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';

const ROOT = path.resolve(process.cwd(), 'out/renderer');
const AUDIT_SCRIPT =
  process.env.UI_AUDIT_SCRIPT ||
  path.join(os.homedir(), '.agents', 'skills', 'ui-craft', 'scripts', 'ui_audit.mjs');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

function runAudit(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [AUDIT_SCRIPT, ...args], {
      stdio: 'inherit',
      windowsHide: true
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ui_audit exited with code ${code}`));
    });
  });
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  const filePath = path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.statusCode = 404;
    res.end('Not found');
    return;
  }
  res.setHeader('Content-Type', MIME[path.extname(filePath)] || 'application/octet-stream');
  fs.createReadStream(filePath).pipe(res);
});

server.listen(0, '127.0.0.1', async () => {
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    await runAudit([
      `${base}/#/main`,
      '--size',
      '1060x670',
      '--strict',
      '--out',
      '.ui-audit/r3-main',
      '--steps',
      'studio-light: wait 200',
      '--steps',
      'studio-mic: click button[aria-label="开关麦克风"]',
      '--steps',
      'studio-dark: click button:has-text("深色外观")',
      '--steps',
      'library: click button:has-text("录像库")',
      '--steps',
      'settings: click button:has-text("设置")'
    ]);

    await runAudit([
      `${base}/#/main`,
      '--size',
      '1060x670',
      '--selector',
      '.control-deck',
      '--strict',
      '--out',
      '.ui-audit/r3-deck-off'
    ]);

    await runAudit([
      `${base}/#/main`,
      '--size',
      '1060x670',
      '--selector',
      '.control-deck',
      '--steps',
      'deck-mic: click button[aria-label="开关麦克风"]',
      '--strict',
      '--out',
      '.ui-audit/r3-deck-on'
    ]);

    await runAudit([
      `${base}/#/floating-bar`,
      '--size',
      '424x56',
      '--strict',
      '--out',
      '.ui-audit/r3-bar'
    ]);

    await runAudit([
      `${base}/#/floating-bar?hint=1`,
      '--size',
      '424x92',
      '--strict',
      '--out',
      '.ui-audit/r3-bar-hint'
    ]);

    await runAudit([
      `${base}/#/region-selector?displayId=0&bw=1080&bh=690&rx=220&ry=140&rw=640&rh=360`,
      '--size',
      '1080x690',
      '--strict',
      '--out',
      '.ui-audit/r3-region'
    ]);

    console.log('ALL_UI_AUDITS_PASSED');
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});
